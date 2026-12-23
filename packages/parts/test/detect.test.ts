import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { LABELS, resolveLabel } from '../labels.js';
import { checkPart } from '../src/checks.js';
import { detectParts, detectPartsWithCrops, estimateBackground } from '../src/detect.js';
import type { BBox, RawImage } from '../src/types.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SHEET1 = path.join(ROOT, 'assets/image_2d6cf6ec.jpg');
const SHEET2 = path.join(ROOT, 'assets/image_fa0f2925.jpg');
const BIN = path.resolve(import.meta.dirname, '../bin/parts.mjs');

type Box = [number, number, number, number]; // x, y, w, h

// Hand-cut boxes from lab/chars/fox-parts/parts/boxes.json and lab/chars/fox-parts-v2/parts/boxes.json.
const HAND1: Record<string, Box> = {
  face: [20, 20, 301, 302],
  eyewhite: [428, 110, 168, 121],
  iris: [797, 114, 113, 113],
  brow: [89, 482, 163, 58],
  nose: [467, 480, 90, 64],
  mouth_keyed: [728, 438, 251, 163],
  mouth_interior: [65, 790, 211, 119],
  body: [346, 729, 332, 295],
};
const HAND2: Record<string, Box> = {
  face: [26, 29, 397, 399],
  hair_front: [495, 56, 157, 120],
  eyewhite: [467, 230, 179, 128],
  iris: [737, 241, 111, 111],
  brow: [100, 476, 192, 66],
  nose: [467, 464, 90, 96],
  mouth_keyed: [654, 449, 268, 160],
  mouth_interior: [54, 609, 260, 113],
  body: [206, 702, 611, 322],
};

// The sheet-1 hand-cut script applies manual fixes 1 to 4. Sheet 2 runs without them.
const SHEET1_OPTIONS = { trimMouthFlicks: true, cleanMouthInterior: true };

function iou(a: Box, b: BBox): number {
  const ix = Math.max(0, Math.min(a[0] + a[2], b.x + b.width) - Math.max(a[0], b.x));
  const iy = Math.max(0, Math.min(a[1] + a[3], b.y + b.height) - Math.max(a[1], b.y));
  const inter = ix * iy;
  return inter / (a[2] * a[3] + b.width * b.height - inter);
}

function magenta(width: number, height: number, bg: [number, number, number] = [255, 0, 255]): RawImage {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) data.set(bg, i * 3);
  return { data, width, height, channels: 3 };
}

function trimTransparent(c: { rgba: Uint8Array; width: number; height: number }) {
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (c.rgba[(y * c.width + x) * 4 + 3] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  const width = x1 - x0 + 1, height = y1 - y0 + 1, rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) rgba.set(c.rgba.subarray(((y + y0) * c.width + x0) * 4, ((y + y0) * c.width + x1 + 1) * 4), y * width * 4);
  return { rgba, width, height };
}

describe('hand-cut parts', () => {
  for (const [name, sheet, hand, options] of [
    ['sheet 1', SHEET1, HAND1, SHEET1_OPTIONS],
    ['sheet 2', SHEET2, HAND2, {}],
  ] as const) {
    it(`${name}: every hand-cut part has IoU >= 0.9 and the same label`, async () => {
      const parts = await detectParts(sheet, options);
      for (const [label, box] of Object.entries(hand)) {
        const part = parts.find((p) => p.label === label);
        expect(part, `${label} missing`).toBeDefined();
        expect(iou(box, part!.bbox), `${label} IoU`).toBeGreaterThanOrEqual(0.9);
        expect(part!.confidence).toBeGreaterThanOrEqual(0.5);
      }
    });
  }

  it('sheet 2: the closed-mouth reference line is returned as unknown with confidence under 0.5', async () => {
    const parts = await detectParts(SHEET2);
    const extra = parts.filter((p) => !(p.label in HAND2));
    expect(extra).toHaveLength(1);
    expect(extra[0].label).toBe('unknown');
    expect(extra[0].confidence).toBeLessThan(0.5);
    expect(extra[0].bbox.x).toBeGreaterThan(380);
    expect(extra[0].bbox.x + extra[0].bbox.width).toBeLessThan(640);
  });

  it('labels are in the label list and aliases resolve', () => {
    expect(resolveLabel('head')).toBe('face');
    expect(resolveLabel('eye')).toBe('eyewhite');
    expect(resolveLabel('tail')).toBe('unknown');
    expect(LABELS).toContain('mouth_interior');
  });
});

describe('trim mouth flicks keeps the outline closed', () => {
  const mouthOf = async (sheet: string, trimMouthFlicks: boolean) => {
    const r = await detectPartsWithCrops(sheet, { trimMouthFlicks });
    const crop = r.crops.find((c) => c.id === 'mouth_keyed')!;
    return { crop, check: checkPart({ id: crop.id, label: 'mouth_keyed', rgba: crop.rgba, width: crop.width, height: crop.height }) };
  };
  it('sheet 2 has round corners and no flicks: the trim would open the outline, so the crop is left untrimmed', async () => {
    const trimmed = await mouthOf(SHEET2, true);
    const plain = await mouthOf(SHEET2, false);
    expect(trimmed.check.failures.map((f) => f.rule)).not.toContain('outline-closed');
    expect(Buffer.from(trimmed.crop.rgba).equals(Buffer.from(plain.crop.rgba))).toBe(true);
  });
  it('sheet 1 still has its flicks trimmed', async () => {
    const trimmed = await mouthOf(SHEET1, true);
    const plain = await mouthOf(SHEET1, false);
    expect(Buffer.from(trimmed.crop.rgba).equals(Buffer.from(plain.crop.rgba))).toBe(false);
    expect(trimmed.check.failures.map((f) => f.rule)).not.toContain('mouth-corners');
  });
});

describe('sheet resolution', () => {
  // Same sheet resampled. Boxes are the detections at 1024 scaled by the resize factor.
  for (const [name, sheet, options] of [['sheet 1', SHEET1, SHEET1_OPTIONS], ['sheet 2', SHEET2, {}]] as const) {
    for (const size of [512, 1536]) {
      it(`${name} at ${size} px: same labels, boxes within IoU 0.8 of the 1024 boxes`, async () => {
        const base = await detectParts(sheet, options);
        const { data, info } = await sharp(sheet).removeAlpha().resize(size, size).raw().toBuffer({ resolveWithObject: true });
        const k = size / 1024;
        const parts = await detectParts({ data, width: info.width, height: info.height, channels: 3 }, options);
        expect(parts.map((p) => p.label).sort()).toEqual(base.map((p) => p.label).sort());
        for (const b of base) {
          const box: Box = [b.bbox.x * k, b.bbox.y * k, b.bbox.width * k, b.bbox.height * k];
          const q = parts.filter((p) => p.label === b.label).sort((a, c) => iou(box, c.bbox) - iou(box, a.bbox))[0];
          expect(iou(box, q.bbox), `${b.id} IoU`).toBeGreaterThanOrEqual(0.8);
        }
      });
    }
  }
});

describe('permuted sheet', () => {
  it('gives the same labels and the same crop pixels', async () => {
    const base = await detectPartsWithCrops(SHEET1);
    const src = await sharp(SHEET1).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    // Same background color as the JPEG's border median, so the alpha ramp is the same.
    const sheet = magenta(1600, 2400, estimateBackground({ data: src.data, width: src.info.width, height: src.info.height, channels: 3 }));
    // Shelf layout in reverse order, 40 px apart, so every part moves.
    let cx = 40, cy = 40, rowH = 0;
    const moved = new Map<string, { x: number; y: number }>();
    for (const part of [...base.parts].reverse()) {
      const crop = base.crops.find((c) => c.id === part.id)!;
      if (cx + crop.width + 40 > sheet.width) { cx = 40; cy += rowH + 40; rowH = 0; }
      for (let y = 0; y < crop.height; y++) for (let x = 0; x < crop.width; x++) {
        if (crop.rgba[(y * crop.width + x) * 4 + 3] === 0) continue;
        const s = ((part.bbox.y + y) * src.info.width + part.bbox.x + x) * 3;
        const d = ((cy + y) * sheet.width + cx + x) * 3;
        for (let k = 0; k < 3; k++) sheet.data[d + k] = src.data[s + k];
      }
      moved.set(part.id, { x: cx, y: cy });
      cx += crop.width + 40;
      rowH = Math.max(rowH, crop.height);
    }
    // The sheet is bigger but the parts keep their size, so the sheet scale is set by hand.
    const perm = await detectPartsWithCrops(sheet, { scale: 1 });
    expect(perm.parts.map((p) => p.label).sort()).toEqual(base.parts.map((p) => p.label).sort());
    for (const part of base.parts) {
      const q = perm.parts.find((p) => p.label === part.label)!;
      const a = base.crops.find((c) => c.id === part.id)!;
      const b = perm.crops.find((c) => c.id === q.id)!;
      // The 2 px pad is clamped at the sheet edge, so compare the opaque extent (the body touches the bottom edge on the sheet).
      const ta = trimTransparent(a), tb = trimTransparent(b);
      expect([tb.width, tb.height]).toEqual([ta.width, ta.height]);
      expect(Buffer.from(tb.rgba).equals(Buffer.from(ta.rgba)), `${part.label} pixels`).toBe(true);
    }
  });
});

describe('edge cases', () => {
  it('a blank sheet returns an empty list', async () => {
    expect(await detectParts(magenta(300, 200))).toEqual([]);
  });

  it('an unmatched shape is returned as unknown with confidence under 0.5', async () => {
    const img = magenta(400, 400);
    for (let y = 0; y < 400; y++) for (let x = 0; x < 400; x++) {
      if ((x - 200) ** 2 + (y - 200) ** 2 <= 80 ** 2) {
        const i = (y * 400 + x) * 3;
        img.data[i] = 30; img.data[i + 1] = 60; img.data[i + 2] = 200; // blue disc
      }
    }
    const parts = await detectParts(img);
    expect(parts).toHaveLength(1);
    expect(parts[0].label).toBe('unknown');
    expect(parts[0].confidence).toBeLessThan(0.5);
  });

  it('components under minArea are dropped', async () => {
    const img = magenta(100, 100);
    for (let y = 40; y < 43; y++) for (let x = 40; x < 43; x++) img.data[(y * 100 + x) * 3 + 1] = 200;
    expect(await detectParts(img, { scale: 1 })).toEqual([]);
  });
});

describe('CLI', () => {
  it('writes parts.json and crops and prints one line per part', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'parts-'));
    const stdout = execFileSync('node', [BIN, 'detect', SHEET1, out], { encoding: 'utf8' });
    const lines = stdout.trim().split('\n');
    const json = JSON.parse(fs.readFileSync(path.join(out, 'parts.json'), 'utf8'));
    expect(lines).toHaveLength(json.length);
    expect(json.length).toBeGreaterThanOrEqual(8);
    for (const p of json) {
      expect(fs.existsSync(path.join(out, `${p.id}.png`))).toBe(true);
      const { x, y, width, height } = p.bbox;
      expect(lines).toContain(`${p.id} ${p.label} ${p.confidence} ${x},${y},${width},${height}`);
    }
  });

  it('exits 0 and writes [] for a blank sheet', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'parts-'));
    const blank = path.join(out, 'blank.png');
    await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 255, g: 0, b: 255 } } }).png().toFile(blank);
    const r = spawnSync('node', [BIN, 'detect', blank, path.join(out, 'o')], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(JSON.parse(fs.readFileSync(path.join(out, 'o/parts.json'), 'utf8'))).toEqual([]);
  });

  it('exits 2 with usage on missing arguments', () => {
    expect(spawnSync('node', [BIN, 'detect'], { encoding: 'utf8' }).status).toBe(2);
  });
});
