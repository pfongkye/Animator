import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPng } from '../src/check-dir.js';
import type { PartImage } from '../src/checks.js';
import { fillTuftBase, TUFT_EDGE_SLOPE } from '../src/tuft-fix.js';

const V3 = path.resolve(import.meta.dirname, '../../../lab/chars/fox-parts-v3');
const ORANGE = [247, 98, 25, 255];

const lastRow = (img: PartImage, x: number) => {
  for (let y = img.height - 1; y >= 0; y--) if (img.rgba[(y * img.width + x) * 4 + 3] > 8) return y;
  return -1;
};

/** 41x60 part, rows 0 to 29 opaque everywhere, rows 30 to 49 only in the centre column 20 (a pointed strand). */
function tuft(): PartImage {
  const img = { rgba: new Uint8Array(41 * 60 * 4), width: 41, height: 60 };
  for (let y = 0; y < 30; y++) for (let x = 0; x < 41; x++) img.rgba.set(ORANGE, (y * 41 + x) * 4);
  for (let y = 30; y < 50; y++) img.rgba.set(ORANGE, (y * 41 + 20) * 4);
  return img;
}

describe('fillTuftBase', () => {
  it('extends the columns beside the strand down to the last row of the centre column, edge columns keep their height', () => {
    const img = tuft();
    const n = fillTuftBase(img);
    expect(n).toBeGreaterThan(0);
    expect(lastRow(img, 20)).toBe(49);
    expect(lastRow(img, 0)).toBe(29);
    expect(lastRow(img, 40)).toBe(29);
    expect(lastRow(img, 1)).toBe(29 + TUFT_EDGE_SLOPE);
    expect(lastRow(img, 10)).toBe(49);
    expect(lastRow(img, 30)).toBe(49);
    expect(img.rgba.length).toBe(41 * 60 * 4);
  });

  it('changes 0 px on a second run', () => {
    const img = tuft();
    fillTuftBase(img);
    expect(fillTuftBase(img)).toBe(0);
  });

  it('committed hair_front.png has no notch: columns 20 px or more from the sides end at or below the row of the centre column', async () => {
    const img = await loadPng(path.join(V3, 'parts/hair_front.png'));
    const base = lastRow(img, Math.floor(img.width / 2));
    const cols = [...Array(img.width).keys()].filter((x) => lastRow(img, x) >= 0);
    const inner = cols.filter((x) => x - cols[0] >= 20 && cols[cols.length - 1] - x >= 20);
    expect(inner.length).toBeGreaterThan(100);
    for (const x of inner) expect(lastRow(img, x)).toBeGreaterThanOrEqual(base);
  });
});
