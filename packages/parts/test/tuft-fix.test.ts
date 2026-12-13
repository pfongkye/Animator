import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPng } from '../src/check-dir.js';
import type { PartImage } from '../src/checks.js';
import { crownRows, fillTuftBase, tuftFloor, TUFT_OUTLINE_RADIUS, TUFT_SIDE_RUN } from '../src/tuft-fix.js';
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
  it('fills every column to the bottom margin past the side run, keeps the centre column, curves the sides and fills pockets', () => {
    const img = tuft();
    const n = fillTuftBase(img, FLOOR);
    expect(n).toBeGreaterThan(0);
    expect(lastRow(img, 20)).toBe(49);
    expect(lastRow(img, 0)).toBe(29);
    expect(lastRow(img, 40)).toBe(29);
    // 41 columns: the side run is TUFT_SIDE_RUN (24) columns, so the columns 20 and 21 away from both ends are past it only in the centre
    expect(lastRow(img, 10)).toBeGreaterThan(lastRow(img, 1));
    expect(lastRow(img, 1)).toBeGreaterThan(29);
    expect(alpha(img, 10, 20)).toBe(255);
    // concave: rows added per column fall from the wing tip towards the crown
    const rise = (x: number) => lastRow(img, x) - lastRow(img, x - 1);
    expect(rise(2)).toBeGreaterThan(rise(19));
    expect(TUFT_SIDE_RUN).toBe(24);
  });

  it('fills a wide part to the bottom margin with no seam between strands', () => {
    const img = { rgba: new Uint8Array(101 * 60 * 4), width: 101, height: 60 };
    for (let y = 0; y < 30; y++) for (let x = 0; x < 101; x++) img.rgba.set(ORANGE, (y * 101 + x) * 4);
    for (let y = 30; y < 40; y++) img.rgba.set(DARK, (y * 101 + 30) * 4), img.rgba.set(DARK, (y * 101 + 70) * 4);
    fillTuftBase(img, Array(101).fill(40));
    for (let x = 25; x <= 75; x++) expect(lastRow(img, x)).toBe(56);
    for (let x = 25; x <= 75; x++) for (let y = 0; y <= 56; y++) expect(alpha(img, x, y)).toBeGreaterThan(8);
  });

  it('draws the outline colour on the new side edges and keeps the old outline', () => {
    const img = tuft();
    fillTuftBase(img, FLOOR);
    expect(px(img, 1, lastRow(img, 1))).toEqual(DARK);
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

describe('committed hair_back.png and layout', () => {
  it('is drawn as hair_back behind the face: layout has hair_back on the hair_front frame, rig-args lists hair_back and not hair_front', () => {
    const { layout } = JSON.parse(fs.readFileSync(path.join(V3, 'layout.json'), 'utf8'));
    expect(layout.hair_back).toEqual({ ...layout.hair_front, src: 'hair_back.png' });
    const rig = JSON.parse(fs.readFileSync(path.join(V3, 'rig-args.json'), 'utf8')).layers.map((l: { path: string }) => path.basename(l.path));
    expect(rig).toContain('hair_back.png');
    expect(rig).not.toContain('hair_front.png');
  });

  it('fills the notches and the wing triangles down to the crown, with no vertical side and no gap under the strands', async () => {
    const hair = await loadPng(path.join(V3, 'parts/hair_back.png'));
    const src = await loadPng(path.join(V3, 'parts/hair_front.png'));
    const face = await loadPng(path.join(V3, 'parts/face.png'));
    const { layout } = JSON.parse(fs.readFileSync(path.join(V3, 'layout.json'), 'utf8'));
    const floor = tuftFloor(crownRows(face, layout.face, layout.hair_front, hair.width), layout.hair_front, hair.height);
    const cols = [...Array(hair.width).keys()].filter((x) => lastRow(hair, x) >= 0);
    // the source part is unchanged: the centre column ends at row 111 (baseY, layout)
    expect(lastRow(src, Math.floor(src.width / 2))).toBe(111);
    // the centre column keeps its pixels down to row 111 and is extended behind the face below it
    expect(lastRow(hair, Math.floor(hair.width / 2))).toBeGreaterThanOrEqual(hair.height - 4);
    // every column TUFT_SIDE_RUN or more from the sides reaches the bottom margin (3 rows clear), so nothing shows between the strands and the crown
    const inner = cols.filter((x) => x - cols[0] >= TUFT_SIDE_RUN && cols[cols.length - 1] - x >= TUFT_SIDE_RUN);
    expect(inner.length).toBeGreaterThan(80);
    for (const x of inner) expect(lastRow(hair, x)).toBeGreaterThanOrEqual(hair.height - 4);
    // every column reaches the crown floor
    for (const x of cols) expect(lastRow(hair, x)).toBeGreaterThanOrEqual(Math.min(floor[x], lastRow(src, x) + 1) - 1);
    // the outer column is not extended: it keeps the source row
    expect(lastRow(hair, cols[0])).toBe(lastRow(src, cols[0]));
    // the sides rise as a curve: the bottom row of the 4th column from each end is at least 8 rows below the outer column
    expect(lastRow(hair, cols[4]) - lastRow(hair, cols[0])).toBeGreaterThanOrEqual(8);
    expect(lastRow(hair, cols[cols.length - 5]) - lastRow(hair, cols[cols.length - 1])).toBeGreaterThanOrEqual(8);
  });
});
