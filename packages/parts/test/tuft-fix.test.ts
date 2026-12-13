import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPng } from '../src/check-dir.js';
import type { PartImage } from '../src/checks.js';
import { crownRows, fillTuftBase, tuftFloor, TUFT_EDGE_SLOPE, TUFT_OUTLINE_RADIUS, TUFT_TURN_MARGIN } from '../src/tuft-fix.js';
import { HAIR_FRONT_OVERLAP } from '../src/place.js';
import fs from 'node:fs';

const V3 = path.resolve(import.meta.dirname, '../../../lab/chars/fox-parts-v3');
const ORANGE = [247, 98, 25, 255];
const DARK = [120, 40, 20, 255];

const alpha = (img: PartImage, x: number, y: number) => img.rgba[(y * img.width + x) * 4 + 3];
const lastRow = (img: PartImage, x: number) => {
  for (let y = img.height - 1; y >= 0; y--) if (alpha(img, x, y) > 8) return y;
  return -1;
};
const px = (img: PartImage, x: number, y: number) => [...img.rgba.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

/** 41x60 part: rows 0 to 28 orange, row 29 dark outline, rows 30 to 49 only in the centre column 20 (a pointed strand). Pixel (10, 20) is a transparent pocket. */
function tuft(): PartImage {
  const img = { rgba: new Uint8Array(41 * 60 * 4), width: 41, height: 60 };
  for (let y = 0; y < 30; y++) for (let x = 0; x < 41; x++) img.rgba.set(y === 29 ? DARK : ORANGE, (y * 41 + x) * 4);
  for (let y = 30; y < 50; y++) img.rgba.set(ORANGE, (y * 41 + 20) * 4);
  img.rgba.fill(0, (20 * 41 + 10) * 4, (20 * 41 + 10) * 4 + 4);
  return img;
}
const FLOOR = Array(41).fill(45);

describe('fillTuftBase', () => {
  it('fills down to the floor, keeps the centre column and the edge columns, slants the sides and fills pockets', () => {
    const img = tuft();
    const n = fillTuftBase(img, FLOOR);
    expect(n).toBeGreaterThan(0);
    expect(lastRow(img, 20)).toBe(49);
    expect(lastRow(img, 0)).toBe(29);
    expect(lastRow(img, 40)).toBe(29);
    expect(lastRow(img, 1)).toBe(29 + TUFT_EDGE_SLOPE);
    expect(lastRow(img, 10)).toBe(45 + TUFT_TURN_MARGIN);
    expect(lastRow(img, 30)).toBe(45 + TUFT_TURN_MARGIN);
    expect(alpha(img, 10, 20)).toBe(255);
    for (let x = 1; x < 41; x++) expect(Math.abs(lastRow(img, x) - lastRow(img, x - 1))).toBeLessThanOrEqual(TUFT_EDGE_SLOPE);
  });

  it('draws the outline colour on the new edges only, and keeps the old outline', () => {
    const img = tuft();
    fillTuftBase(img, FLOOR);
    const bottom = 45 + TUFT_TURN_MARGIN;
    expect(px(img, 15, bottom)).toEqual(DARK);
    expect(px(img, 15, bottom - 1)).toEqual(DARK);
    expect(px(img, 15, bottom - Math.ceil(TUFT_OUTLINE_RADIUS) - 1)).toEqual(ORANGE);
    expect(px(img, 15, 29)).toEqual(DARK);
    expect(px(img, 15, 10)).toEqual(ORANGE);
  });

  it('changes 0 px on a second run', () => {
    const img = tuft();
    fillTuftBase(img, FLOOR);
    const before = Uint8Array.from(img.rgba);
    expect(fillTuftBase(img, FLOOR)).toBe(0);
    expect(img.rgba).toEqual(before);
  });
});

describe('tuftFloor', () => {
  it('puts the floor HAIR_FRONT_OVERLAP canvas px under the crown and caps it 3 rows above the bottom', () => {
    const hair = { src: 'h.png', cx: 50, cy: 50, w: 100 };
    const crown: (number | null)[] = Array(100).fill(60);
    crown[1] = null;
    crown[2] = 200;
    const rows = tuftFloor(crown, hair, 100);
    expect(rows[0]).toBe(Math.floor(60 + HAIR_FRONT_OVERLAP - 0) - 1);
    expect(rows[1]).toBe(-1);
    expect(rows[2]).toBe(96);
  });
});

describe('committed hair_front.png', () => {
  it('has no gap to the head crown and no vertical side', async () => {
    const hair = await loadPng(path.join(V3, 'parts/hair_front.png'));
    const face = await loadPng(path.join(V3, 'parts/face.png'));
    const { layout } = JSON.parse(fs.readFileSync(path.join(V3, 'layout.json'), 'utf8'));
    const floor = tuftFloor(crownRows(face, layout.face, layout.hair_front, hair.width), layout.hair_front, hair.height);
    const cols = [...Array(hair.width).keys()].filter((x) => lastRow(hair, x) >= 0);
    const centre = lastRow(hair, Math.floor(hair.width / 2));
    // 1. every column 30 px or more from the sides reaches the crown floor
    const inner = cols.filter((x) => x - cols[0] >= 45 && cols[cols.length - 1] - x >= 45);
    expect(inner.length).toBeGreaterThan(50);
    for (const x of inner) expect(lastRow(hair, x)).toBeGreaterThanOrEqual(floor[x]);
    // 2. the lowest row of the centre column is unchanged (baseY, layout)
    expect(centre).toBe(111);
    // 3. no vertical side: beyond the 6 outermost columns (the curve of the old silhouette) neighbouring columns differ by at most the edge slope plus 1
    const step = (i: number) => Math.abs(lastRow(hair, cols[i]) - lastRow(hair, cols[i - 1]));
    for (let i = 6; i < 40; i++) expect(step(i)).toBeLessThanOrEqual(TUFT_EDGE_SLOPE + 1);
    for (let i = cols.length - 40; i < cols.length - 6; i++) expect(step(i)).toBeLessThanOrEqual(TUFT_EDGE_SLOPE + 1);
    // 4. the new bottom edge carries the dark outline colour
    const x = inner[Math.floor(inner.length / 2) - 8];
    const p = px(hair, x, lastRow(hair, x));
    expect(p[0]).toBeLessThan(160);
  });
});
