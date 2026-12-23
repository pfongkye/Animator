import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { loadPng } from '../src/check-dir.js';
import { fixLowerLipDir, joinLowerLip, muzzleColour } from '../src/lip-fix.js';
import type { Canvas } from '../src/mouth-fixes.js';

const W = 40, H = 40;
const DARK = [40, 22, 15], GREEN = [0, 255, 0], LIP = [240, 204, 179], CREAM = [253, 245, 226];

/** A keyed mouth: a dark box outline (x 5-34, y 5-20) round a green opening, and a lip piece at y 25-28 that does not touch it. */
function mouth(withLip = true): Canvas {
  const rgba = new Uint8Array(W * H * 4);
  const set = (x: number, y: number, c: number[]) => rgba.set([...c, 255], (y * W + x) * 4);
  for (let y = 5; y <= 20; y++) for (let x = 5; x <= 34; x++) set(x, y, y === 5 || y >= 19 || x <= 6 || x >= 33 ? DARK : GREEN);
  if (withLip) for (let y = 25; y <= 28; y++) for (let x = 12; x <= 27; x++) set(x, y, LIP);
  return { rgba, w: W, h: H, x0: 0, y0: 0 };
}
const px = (c: Canvas, x: number, y: number) => Array.from(c.rgba.subarray((y * c.w + x) * 4, (y * c.w + x) * 4 + 4));

describe('joinLowerLip', () => {
  it('fills the gap under the outline down to the lip piece and paints both the skin colour', () => {
    const c = mouth();
    const n = joinLowerLip(c, CREAM);
    expect(n).toBe(16 * 8);
    for (let y = 21; y <= 28; y++) expect(px(c, 20, y)).toEqual([...CREAM, 255]);
    expect(px(c, 20, 29)[3]).toBe(0);
    expect(px(c, 8, 22)[3]).toBe(0);
    expect(px(c, 20, 20)).toEqual([...DARK, 255]);
    expect(px(c, 20, 10)).toEqual([...GREEN, 255]);
  });
  it('changes nothing when no piece floats under the outline, and is idempotent', () => {
    const c = mouth(false);
    const before = Uint8Array.from(c.rgba);
    expect(joinLowerLip(c, CREAM)).toBe(0);
    expect(c.rgba).toEqual(before);
    const d = mouth();
    joinLowerLip(d, CREAM);
    expect(joinLowerLip(d, CREAM)).toBe(0);
  });
});

describe('muzzleColour', () => {
  it('is the median light pixel of the lower middle of the face', () => {
    const rgba = new Uint8Array(100 * 100 * 4);
    for (let i = 0; i < 100 * 100; i++) rgba.set([240, 100, 30, 255], i * 4);
    for (let y = 70; y < 95; y++) for (let x = 30; x < 70; x++) rgba.set([...CREAM, 255], (y * 100 + x) * 4);
    expect(muzzleColour({ rgba, width: 100, height: 100 })).toEqual(CREAM);
  });
  it('throws when the face has no light pixel there', () => {
    const rgba = new Uint8Array(100 * 100 * 4).fill(255);
    for (let i = 0; i < 100 * 100; i++) rgba.set([240, 100, 30, 255], i * 4);
    expect(() => muzzleColour({ rgba, width: 100, height: 100 })).toThrow(/no muzzle colour/);
  });
});

describe('fixLowerLipDir', () => {
  it('rewrites mouth_keyed.png in the folder with the colour of face.png', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lip-'));
    const m = mouth();
    await sharp(Buffer.from(m.rgba), { raw: { width: W, height: H, channels: 4 } }).png().toFile(path.join(dir, 'mouth_keyed.png'));
    const face = new Uint8Array(100 * 100 * 4);
    for (let i = 0; i < 100 * 100; i++) face.set([...CREAM, 255], i * 4);
    await sharp(Buffer.from(face), { raw: { width: 100, height: 100, channels: 4 } }).png().toFile(path.join(dir, 'face.png'));
    expect(await fixLowerLipDir(dir)).toBe(16 * 8);
    const out = await loadPng(path.join(dir, 'mouth_keyed.png'));
    expect(Array.from(out.rgba.subarray((25 * W + 20) * 4, (25 * W + 20) * 4 + 4))).toEqual([...CREAM, 255]);
    expect(await fixLowerLipDir(dir)).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
