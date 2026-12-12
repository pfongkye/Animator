import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Label } from '../labels.js';
import { checkPart, edgeBandMask, measureRule, type CheckablePart, type PartImage } from '../src/checks.js';
import { checkDir } from '../src/check-dir.js';
import { detectPartsWithCrops } from '../src/detect.js';
import { writeResult } from '../src/crops.js';
import { DEFAULT_RULES, RULE_CODES, type RuleCode } from '../src/rules.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SHEET2 = path.join(ROOT, 'assets/image_fa0f2925.jpg');
const HAND_V2 = path.join(ROOT, 'lab/chars/fox-parts-v2/parts');
const BIN = path.resolve(import.meta.dirname, '../bin/parts.mjs');

type Crop = PartImage & { id: string; label: Label };
let crops: Map<string, Crop>;
let outDir: string;

beforeAll(async () => {
  const result = await detectPartsWithCrops(SHEET2);
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'checks-'));
  await writeResult(outDir, result);
  crops = new Map(result.parts.map((p, i) => [p.id, { ...result.crops[i], label: p.label }]));
});

const copy = (c: Crop): Crop => ({ ...c, rgba: new Uint8Array(c.rgba) });
const px = (img: PartImage, x: number, y: number) => (y * img.width + x) * 4;
const lum = (img: PartImage, i: number) => 0.299 * img.rgba[i] + 0.587 * img.rgba[i + 1] + 0.114 * img.rgba[i + 2];

/** Same pixels on a canvas with extra transparent columns on the left and right. */
function padCanvas(c: Crop, left: number, right: number): Crop {
  const width = c.width + left + right, rgba = new Uint8Array(width * c.height * 4);
  for (let y = 0; y < c.height; y++) rgba.set(c.rgba.subarray(y * c.width * 4, (y + 1) * c.width * 4), (y * width + left) * 4);
  return { ...c, rgba, width };
}

// Fixtures: each edits a passing part of sheet 2 to break one rule.
const FIXTURES: Record<RuleCode, () => CheckablePart> = {
  // Clears a 7 px wide slit through the outline at the top of the face, down to the fill.
  'outline-closed': () => {
    const c = copy(crops.get('face')!);
    const cx = c.width >> 1;
    for (let y = 0; y < c.height; y++) {
      const i = px(c, cx, y);
      if (c.rgba[i + 3] >= 128 && lum(c, i) >= DEFAULT_RULES.outlineLuminance) break; // reached the fill
      for (let x = cx - 3; x <= cx + 3; x++) c.rgba[px(c, x, y) + 3] = 0;
    }
    return c;
  },
  // Green falls from 255 on the left to 199 on the right.
  'mouth-green-flat': () => {
    const c = copy(crops.get('mouth_keyed')!);
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const i = px(c, x, y);
      if (c.rgba[i + 3] >= 128 && c.rgba[i + 1] > 200 && c.rgba[i] < 60) c.rgba[i + 1] = 255 - Math.round((56 * x) / c.width);
    }
    return c;
  },
  // Draws a 4 px high, 15 px long outline-colored stroke left of the left corner.
  'mouth-corners': () => {
    const c = padCanvas(copy(crops.get('mouth_keyed')!), 20, 20);
    let x0 = c.width, y0 = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (c.rgba[px(c, x, y) + 3] >= 128 && x < x0) { x0 = x; y0 = y; }
    for (let y = y0 - 1; y <= y0 + 2; y++) for (let x = x0 - 15; x < x0; x++) c.rgba.set([30, 20, 20, 255], px(c, x, y));
    return c;
  },
  // One opaque pixel in the top left corner of the nose crop.
  'edge-touch': () => {
    const c = copy(crops.get('nose')!);
    c.rgba.set([30, 20, 20, 255], 0);
    return c;
  },
  // Paints a black outline over the 3 px edge band of the mouth interior.
  'interior-no-outline': () => {
    const c = copy(crops.get('mouth_interior')!);
    const band = edgeBandMask(c, DEFAULT_RULES.edgeBand);
    for (let i = 0; i < c.width * c.height; i++) if (band[i] && c.rgba[i * 4 + 3] >= 128) c.rgba.set([10, 10, 10, 255], i * 4);
    return c;
  },
  // Moves the iris 20% of the eye-white width to the left on its canvas.
  'iris-centred': () => {
    const eye = crops.get('eyewhite')!;
    const shift = Math.round(0.2 * eye.width);
    return { ...padCanvas(copy(crops.get('iris')!), 0, 2 * shift), eyewhite: eye };
  },
};

describe('criterion 1: accepted fox parts pass every rule that applies', () => {
  it('detected sheet 2: only body fails, and only edge-touch (it runs off the sheet)', () => {
    const failing: Record<string, string[]> = {};
    for (const c of crops.values()) {
      const eye = c.label === 'iris' ? crops.get('eyewhite') : undefined;
      const r = checkPart({ ...c, eyewhite: eye });
      if (!r.passed) failing[c.id] = r.failures.map((f) => f.rule);
    }
    expect(failing).toEqual({ body: ['edge-touch'] });
  });

  it('hand-cut lab/chars/fox-parts-v2/parts: same result', async () => {
    const failing: Record<string, string[]> = {};
    const labels = ['face', 'hair_front', 'eyewhite', 'iris', 'brow', 'nose', 'mouth_keyed', 'mouth_interior', 'body'] as const;
    const load = async (l: string): Promise<PartImage> => {
      const { data, info } = await sharp(path.join(HAND_V2, `${l}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return { rgba: new Uint8Array(data), width: info.width, height: info.height };
    };
    const eye = await load('eyewhite');
    for (const l of labels) {
      const r = checkPart({ id: l, label: l, ...(await load(l)), eyewhite: l === 'iris' ? eye : undefined });
      if (!r.passed) failing[l] = r.failures.map((f) => f.rule);
    }
    expect(failing).toEqual({ body: ['edge-touch'] });
  });
});

describe('criteria 2 to 4: one fixture per rule fails exactly that rule', () => {
  for (const rule of RULE_CODES) {
    it(rule, () => {
      const part = FIXTURES[rule]();
      const r = checkPart(part);
      expect(r.passed).toBe(false);
      expect(r.failures.map((f) => f.rule)).toEqual([rule]);
      const f = r.failures[0];
      expect(f.measured).toBeGreaterThan(f.limit);
      expect(f.limit).toBeGreaterThanOrEqual(0);
      // The message names the part id, the rule, the measured value and the limit.
      expect(f.message.startsWith(`${part.id}: ${rule}: ${f.measured} `)).toBe(true);
      expect(f.message.endsWith(`measured, limit ${f.limit}`)).toBe(true);
    });
  }

  it('the message has the form "<id>: <rule>: <measured> <unit> measured, limit <limit>"', () => {
    const f = checkPart(FIXTURES['mouth-green-flat']()).failures[0];
    expect(f.message).toBe(`mouth_keyed: mouth-green-flat: ${f.measured} per channel measured, limit 24`);
    expect(f.measured).toBeGreaterThan(24);
  });

  it('each fixture passes when its edit is undone (the unedited part passes)', () => {
    for (const id of ['face', 'mouth_keyed', 'nose', 'mouth_interior']) expect(checkPart(crops.get(id)!).passed).toBe(true);
    expect(checkPart({ ...crops.get('iris')!, eyewhite: crops.get('eyewhite') }).passed).toBe(true);
  });

  it('a rule does not run on labels it does not name', () => {
    // A green-gradient mouth_interior is not a mouth-green-flat failure. An opened-outline hair_front is not an outline-closed failure.
    const mouth = FIXTURES['mouth-green-flat']();
    expect(checkPart({ ...mouth, label: 'mouth_interior' }).failures.map((f) => f.rule)).not.toContain('mouth-green-flat');
    const face = FIXTURES['outline-closed']();
    expect(checkPart({ ...face, label: 'hair_front' }).passed).toBe(true);
  });

  it('limits come from the rules object', () => {
    const loose = { ...DEFAULT_RULES, mouthGreenTolerance: 200 };
    expect(checkPart(FIXTURES['mouth-green-flat'](), loose).passed).toBe(true);
  });
});

describe('criterion 5: CLI', () => {
  const run = (dir: string) => spawnSync('node', [BIN, 'check', dir], { encoding: 'utf8' });

  it('exits 1 on the detected fox (body fails edge-touch) and writes checks.json', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checks-cli-'));
    await writeResult(dir, await detectPartsWithCrops(SHEET2));
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('body: edge-touch: 606 opaque pixels on the image edge measured, limit 0');
    const json = JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8'));
    expect(json.map((c: { id: string }) => c.id)).toEqual(JSON.parse(fs.readFileSync(path.join(dir, 'parts.json'), 'utf8')).map((p: { id: string }) => p.id));
    for (const c of json) expect(Object.keys(c)).toEqual(['id', 'label', 'passed', 'failures']);
    expect(json.filter((c: { passed: boolean }) => !c.passed).map((c: { id: string }) => c.id)).toEqual(['body']);
  });

  it('exits 0 when every part passes and still writes checks.json', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checks-cli-'));
    const result = await detectPartsWithCrops(SHEET2);
    const keep = result.parts.filter((p) => p.id !== 'body');
    await writeResult(dir, { parts: keep, crops: result.crops.filter((c) => c.id !== 'body') });
    const r = run(dir);
    expect(r.status).toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8')).every((c: { passed: boolean }) => c.passed)).toBe(true);
  });

  it('exits 1 with failures[] filled for a fixture folder, 2 without arguments', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'checks-cli-'));
    const f = FIXTURES['edge-touch']();
    await sharp(f.rgba, { raw: { width: f.width, height: f.height, channels: 4 } }).png().toFile(path.join(dir, 'nose.png'));
    fs.writeFileSync(path.join(dir, 'parts.json'), JSON.stringify([{ id: 'nose', label: 'nose', bbox: { x: 0, y: 0, width: f.width, height: f.height }, confidence: 1 }]));
    expect(run(dir).status).toBe(1);
    const json = JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8'));
    expect(json[0].failures[0]).toMatchObject({ rule: 'edge-touch', measured: 1, limit: 0 });
    expect(spawnSync('node', [BIN, 'check'], { encoding: 'utf8' }).status).toBe(2);
  });

  it('checkDir pairs the iris with the eyewhite', async () => {
    const checks = await checkDir(outDir);
    expect(checks.find((c) => c.id === 'iris')!.passed).toBe(true);
  });
});

describe('lone full body (assets/image_d18bf56b.png)', () => {
  it('is one part labelled body and passes edge-touch with 0 px', async () => {
    const result = await detectPartsWithCrops(path.join(ROOT, 'assets/image_d18bf56b.png'));
    expect(result.parts).toHaveLength(1);
    expect(result.parts[0].label).toBe('body');
    const part = { ...result.crops[0], label: result.parts[0].label };
    expect(measureRule(part, 'edge-touch')).toBe(0);
    expect(checkPart(part).passed).toBe(true);
  });
});
