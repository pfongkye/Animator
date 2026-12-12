import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { PartImage } from '../src/checks.js';
import { checkComposedDir, measureLipTicks } from '../src/composed.js';
import { LIP_TICKS_MAX_PERCENT } from '../src/rules.js';

const BIN = path.resolve(import.meta.dirname, '../bin/parts.mjs');
const W = 100, H = 60;

const blank = (): PartImage => ({ rgba: new Uint8Array(W * H * 4), width: W, height: H });
function fill(img: PartImage, x0: number, x1: number, y0: number, y1: number, rgba: [number, number, number, number]) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) img.rgba.set(rgba, (y * W + x) * 4);
}
const INK: [number, number, number, number] = [40, 20, 15, 255];

/** lip_upper: a flat line, rows 30 to 35, x 10 to 89. preview: the same line on orange, plus ticks 6 rows tall above the given columns. */
function scene(tickColumns: number[]) {
  const lip = blank(), preview = blank();
  fill(lip, 10, 89, 30, 35, INK);
  fill(preview, 0, W - 1, 0, H - 1, [248, 97, 24, 255]);
  fill(preview, 10, 89, 30, 35, INK);
  for (const x of tickColumns) fill(preview, x, x, 24, 29, INK);
  return { lip, preview };
}

describe('lip-ticks measure', () => {
  it('finds no tick on a clean line and passes', () => {
    const { lip, preview } = scene([]);
    expect(measureLipTicks(lip, preview)).toEqual({ percent: 0, columns: [] });
  });

  it('throws on an empty lip_upper and on a preview of another size', () => {
    const { lip, preview } = scene([]);
    const empty = { ...lip, rgba: new Uint8Array(lip.rgba.length) };
    expect(() => measureLipTicks(empty, preview)).toThrow(/no opaque pixel/);
    expect(() => measureLipTicks(lip, { ...preview, width: preview.width + 1 })).toThrow(/preview is/);
  });

  it('finds one and two column wide ticks and fails the limit', () => {
    const { lip, preview } = scene([30, 31, 60]);
    const m = measureLipTicks(lip, preview);
    expect(m.columns).toEqual([30, 31, 60]);
    expect(m.percent).toBe(3.8); // 3 of 80 columns
    expect(m.percent).toBeGreaterThan(LIP_TICKS_MAX_PERCENT);
  });

  it('does not count a sloped line or a rise under 3 px', () => {
    const lip = blank(), preview = blank();
    fill(lip, 10, 89, 20, 40, INK);
    fill(preview, 0, W - 1, 0, H - 1, [248, 97, 24, 255]);
    for (let x = 10; x <= 89; x++) fill(preview, x, x, 20 + Math.floor((x - 10) / 4), 40, INK); // 0.25 px per column
    fill(preview, 50, 50, 28, 29, INK); // 2 rows above a top at 30
    expect(measureLipTicks(lip, preview).columns).toEqual([]);
  });

  it('skips columns where the nose layer is opaque (the nose line is art)', () => {
    const { lip, preview } = scene([60]);
    const nose = blank();
    fill(nose, 59, 61, 10, 29, INK);
    expect(measureLipTicks(lip, preview, nose).columns).toEqual([]);
    expect(measureLipTicks(lip, preview).columns).toEqual([60]);
  });
});

describe('parts check-composed', () => {
  async function write(dir: string, name: string, img: PartImage) {
    await sharp(img.rgba, { raw: { width: img.width, height: img.height, channels: 4 } }).png().toFile(path.join(dir, name));
  }
  async function layers(ticks: number[]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'composed-'));
    const { lip, preview } = scene(ticks);
    await write(dir, 'lip_upper.png', lip);
    await write(dir, 'preview.png', preview);
    return dir;
  }
  const run = (...args: string[]) => spawnSync('node', [BIN, ...args], { encoding: 'utf8' });

  it('checkComposedDir reports the measure and the named limit', async () => {
    const c = await checkComposedDir(await layers([30, 60]));
    expect(c).toMatchObject({ rule: 'lip-ticks', passed: false, measured: 2.5, limit: LIP_TICKS_MAX_PERCENT, columns: [30, 60] });
    expect(c.message).toBe('preview: lip-ticks: 2.5 % of lip line columns measured, limit 1');
  });

  it('exits 1 on ticks, 0 on a clean preview, 2 on bad usage', async () => {
    const bad = run('check-composed', await layers([30, 60]));
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain('lip-ticks: 2.5 %');
    const clean = run('check-composed', await layers([]));
    expect(clean.status).toBe(0);
    expect(clean.stdout).toContain('lip-ticks: 0 %');
    expect(run('check-composed').status).toBe(2);
    expect(run('check-composed', '/nonexistent-dir').status).toBe(1);
  });
});
