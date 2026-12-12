import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { PartImage } from '../src/checks.js';
import { loadPng } from '../src/check-dir.js';
import { countOrange, fillChinV, fixChinDir } from '../src/chin-fix.js';
import { checkChinVDir } from '../src/composed.js';
import { CHIN_V_MAX_PIXELS } from '../src/rules.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const V3 = path.join(ROOT, 'lab/chars/fox-parts-v3');
const BIN = path.resolve(import.meta.dirname, '../bin/parts.mjs');
const CREAM: [number, number, number, number] = [255, 244, 226, 255];
const ORANGE: [number, number, number, number] = [247, 98, 25, 255];

const image = (w: number, h: number, rgba: [number, number, number, number]): PartImage => {
  const img = { rgba: new Uint8Array(w * h * 4), width: w, height: h };
  for (let i = 0; i < w * h; i++) img.rgba.set(rgba, i * 4);
  return img;
};
const paint = (img: PartImage, x0: number, x1: number, y0: number, y1: number, rgba: number[]) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) img.rgba.set(rgba, (y * img.width + x) * 4);
};
const write = (dir: string, name: string, img: PartImage) =>
  sharp(img.rgba, { raw: { width: img.width, height: img.height, channels: 4 } }).png().toFile(path.join(dir, name));

/** Face 100x100 at scale 1 (cx 50, cy 50): cream with an orange block above row 40 and an orange V from row 40 to 70 in columns 40 to 59. Mouth 40x20 at canvas x 30 to 69, y 40 to 59, outline top at row 40. */
function scene() {
  const face = image(100, 100, CREAM);
  paint(face, 0, 99, 0, 39, ORANGE);
  paint(face, 40, 59, 40, 70, ORANGE);
  const mouth = image(40, 20, [0, 0, 0, 0]);
  paint(mouth, 0, 39, 0, 19, [30, 10, 5, 255]);
  return { face, faceEntry: { src: 'face.png', cx: 50, cy: 50, w: 100 }, mouth, mouthEntry: { src: 'mouth_keyed.png', cx: 50, cy: 50, w: 40 } };
}

describe('fillChinV', () => {
  it('paints the orange V under the lip line cream and keeps the orange above it', () => {
    const { face, faceEntry, mouth, mouthEntry } = scene();
    const n = fillChinV(face, faceEntry, mouth, mouthEntry);
    // Mouth rows are 40 to 59 (bottom edge 60): those 20 rows of the V are filled.
    expect(n).toBe(20 * 20);
    expect(countOrange(face, 40, 40, 59, 59)).toBe(0);
    expect(countOrange(face, 0, 0, 99, 39)).toBe(100 * 40);
    expect(countOrange(face, 40, 60, 59, 70)).toBe(20 * 11);
    expect(Array.from(face.rgba.slice((50 * 100 + 50) * 4, (50 * 100 + 50) * 4 + 4))).toEqual(CREAM);
  });

  it('changes nothing outside the mouth columns', () => {
    const { face, faceEntry, mouth, mouthEntry } = scene();
    paint(face, 0, 9, 41, 59, ORANGE);
    fillChinV(face, faceEntry, mouth, mouthEntry);
    expect(countOrange(face, 0, 41, 9, 59)).toBe(10 * 19);
  });

  it('fixChinDir rewrites face.png and a second run changes 0 px', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chin-'));
    const { face, faceEntry, mouth, mouthEntry } = scene();
    await write(dir, 'face.png', face);
    await write(dir, 'mouth_keyed.png', mouth);
    const layout = path.join(dir, 'layout.json');
    fs.writeFileSync(layout, JSON.stringify({ layout: { face: faceEntry, mouth_inner: mouthEntry } }));
    expect(await fixChinDir(dir, layout)).toBeGreaterThan(0);
    expect(countOrange(await loadPng(path.join(dir, 'face.png')), 40, 40, 59, 59)).toBe(0);
    expect(await fixChinDir(dir, layout)).toBe(0);
    const r = spawnSync('node', [BIN, 'fix-chin', dir, layout], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('face chin-v: 0 px painted cream');
    expect(spawnSync('node', [BIN, 'fix-chin', dir], { encoding: 'utf8' }).status).toBe(2);
  });
});

describe('committed fox-parts-v3 face', () => {
  it('has no orange pixel under the lip line inside the mouth_inner columns (the chin V is painted cream)', async () => {
    const { layout } = JSON.parse(fs.readFileSync(path.join(V3, 'layout.json'), 'utf8'));
    const face = await loadPng(path.join(V3, 'parts/face.png'));
    const mouth = await loadPng(path.join(V3, 'parts', layout.mouth_inner.src));
    const s = layout.face.w / face.width;
    const left = layout.face.cx - layout.face.w / 2, top = layout.face.cy - (face.height * s) / 2;
    const mouthBottom = layout.mouth_inner.cy + (mouth.height * layout.mouth_inner.w) / mouth.width / 2;
    const y0 = Math.ceil((692 - top) / s), y1 = Math.floor((mouthBottom - top) / s);
    const x0 = Math.ceil((layout.mouth_inner.cx - layout.mouth_inner.w / 2 - left) / s), x1 = Math.floor((layout.mouth_inner.cx + layout.mouth_inner.w / 2 - left) / s);
    expect(countOrange(face, x0, y0, x1, y1)).toBe(0);
  });
});

describe('chin-v composed check', () => {
  async function layers(orangeRows: boolean) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinv-'));
    const face = image(100, 100, CREAM);
    paint(face, 0, 99, 0, 30, ORANGE);
    if (orangeRows) paint(face, 40, 59, 31, 70, ORANGE);
    const up = image(100, 100, [0, 0, 0, 0]);
    paint(up, 30, 69, 25, 30, [30, 10, 5, 255]);
    const low = image(100, 100, [0, 0, 0, 0]);
    paint(low, 35, 64, 40, 80, [230, 215, 190, 255]);
    for (const [n, img] of [['face', face], ['lip_upper', up], ['lip_lower', low]] as const) await write(dir, `${n}.png`, img);
    return dir;
  }

  it('counts orange face pixels CHIN_V_EDGE_ROWS under the lip_upper box and fails above the named limit', async () => {
    const bad = (await checkChinVDir(await layers(true)))!;
    // lip_upper bottom row 30, skip rows 31 to 35, count rows 36 to 80 (lip_lower bottom) in columns 30 to 69: V rows 36 to 70 in columns 40 to 59.
    expect(bad).toMatchObject({ rule: 'chin-v', passed: false, measured: 35 * 20, limit: CHIN_V_MAX_PIXELS });
    expect(bad.message).toBe(`face: chin-v: 700 orange px under the upper lip line, limit ${CHIN_V_MAX_PIXELS}`);
    expect((await checkChinVDir(await layers(false)))).toMatchObject({ passed: true, measured: 0 });
  });

  it('skips a layer set with no lip_lower and exits 1 from check-composed on the V', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chinv-'));
    expect(await checkChinVDir(dir)).toBeUndefined();
    const r = spawnSync('node', [BIN, 'check-composed', await layers(true)], { encoding: 'utf8' });
    expect(r.status).toBe(1);
  });
});
