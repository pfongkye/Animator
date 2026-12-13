import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { loadPng } from './check-dir.js';
import type { PartImage } from './checks.js';
import { HAIR_FRONT_OVERLAP, type LayoutEntry } from './place.js';

/** Alpha above which a pixel counts as opaque (the threshold of Iki's measure_layers). */
const OPAQUE = 8;
/** Pixels with red at least this are body colour. Chosen: 200. */
const BODY_RED_MIN = 200;
/** Opaque pixels (alpha 200 or more) with red below this are the dark outline. Chosen: 160. */
const OUTLINE_RED_MAX = 160;
/** Rows kept clear at the bottom of the part, so the bottom edge of the image stays transparent for `measure_layers`. Chosen: 3. */
const BOTTOM_MARGIN = 3;

/**
 * Columns over which each side of the fill rises from the wing tip to the head crown. Chosen: 24. The side follows a quadratic ease-out, so it leaves the wing tip steeply
 * and meets the crown level with a horizontal tangent, a concave curve with no slanted leg and no corner.
 */
export const TUFT_SIDE_RUN = 24;
/** Radius in part px of the outline drawn along the new edges. Chosen: 2.5 (about 3 px thick). */
export const TUFT_OUTLINE_RADIUS = 2.5;

/**
 * Last row the fill may reach in each column of the part, from the head crown below it. `crown[x]` is the crown row of the head under column x in part rows
 * (null if the head does not reach the column). The floor is `HAIR_FRONT_OVERLAP` canvas px below the crown, capped by BOTTOM_MARGIN rows from the bottom of the image.
 */
export function tuftFloor(crownY: (number | null)[], hair: LayoutEntry, hairH: number): (number)[] {
  const scale = hair.w / crownY.length;
  const top = hair.cy - (hairH * scale) / 2;
  return crownY.map((y) => (y === null ? -1 : Math.min(hairH - 1 - BOTTOM_MARGIN, Math.floor((y + HAIR_FRONT_OVERLAP - top) / scale) - 1)));
}

/**
 * Fills the space between the tuft and the head in the part that is drawn behind the face (`hair_back`). The source part ends in strands: the lowest point is near the centre and the lobes beside it end up to 48 px higher.
 * Each column with opaque pixels is filled from its first opaque row down to the bottom of the part (BOTTOM_MARGIN rows clear), except within TUFT_SIDE_RUN columns of the outer columns,
 * where the bottom follows a concave curve from the last opaque row of the outer column to `floor[x]` (the crown plus the placement overlap). Everything below the crown is covered by the face plate, so no bottom edge shows.
 * Painted pixels are the mean body colour, and those within TUFT_OUTLINE_RADIUS of a transparent pixel get the outline colour (the mean of the dark opaque pixels of the part).
 * The centre column keeps its pixels, so `baseY` and the placement stay. A second run changes 0 px. Returns the number of pixels painted.
 */
export function fillTuftBase(img: PartImage, floor: number[]): number {
  const { rgba, width: w, height: h } = img;
  const a = (x: number, y: number) => rgba[(y * w + x) * 4 + 3];
  const last = (x: number) => { for (let y = h - 1; y >= 0; y--) if (a(x, y) > OPAQUE) return y; return -1; };
  const mean = (pick: (i: number) => boolean) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < w * h; i++) if (pick(i)) { r += rgba[i * 4]; g += rgba[i * 4 + 1]; b += rgba[i * 4 + 2]; n++; }
    return n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n), 255] : null;
  };
  const fill = mean((i) => rgba[i * 4 + 3] > OPAQUE && rgba[i * 4] >= BODY_RED_MIN);
  const line = mean((i) => rgba[i * 4 + 3] >= 200 && rgba[i * 4] < OUTLINE_RED_MAX);
  if (!fill || !line) return 0;
  const cols = [...Array(w).keys()].filter((x) => last(x) >= 0);
  const first = cols[0], end = cols[cols.length - 1];
  const painted: number[] = [];
  for (const x of cols) {
    const left = x - first <= end - x;
    const edgeRow = left ? last(first) : last(end);
    const t = Math.min(1, Math.min(x - first, end - x) / TUFT_SIDE_RUN);
    const target = Math.max(floor[x], edgeRow);
    const curve = Math.round(edgeRow + (target - edgeRow) * (1 - (1 - t) * (1 - t)));
    const bottom = t >= 1 ? h - 1 - BOTTOM_MARGIN : Math.min(curve, h - 1 - BOTTOM_MARGIN);
    let top = 0;
    while (a(x, top) <= OPAQUE) top++;
    for (let y = top; y <= bottom; y++) if (a(x, y) <= OPAQUE) painted.push(y * w + x);
  }
  for (const i of painted) rgba.set(fill, i * 4);
  // Anti-aliased edge pixels of the old silhouette that now touch the fill are made opaque in the outline colour, so no fringe shows between the old edge and the fill.
  for (const i of painted) {
    const x = i % w, y = Math.floor(i / w);
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0]]) {
      const px = x + dx, py = y + dy;
      if (px < 0 || py < 0 || px >= w) continue;
      const j = (py * w + px) * 4 + 3;
      if (rgba[j] > OPAQUE && rgba[j] < 255) { rgba.set(line, j - 3); }
    }
  }
  const R = Math.ceil(TUFT_OUTLINE_RADIUS);
  const edge = (x: number, y: number) => {
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dy * dy > TUFT_OUTLINE_RADIUS * TUFT_OUTLINE_RADIUS) continue;
      const px = x + dx, py = y + dy;
      if (px < 0 || py < 0 || px >= w || py >= h || a(px, py) <= OPAQUE) return true;
    }
    return false;
  };
  const dark = painted.filter((i) => edge(i % w, Math.floor(i / w)));
  for (const i of dark) rgba.set(line, i * 4);
  return painted.length;
}

/** Crown row of the head plate under each column of the hair part, in hair part rows (null where the plate has no opaque pixel in the column). */
export function crownRows(face: PartImage, faceEntry: LayoutEntry, hair: LayoutEntry, hairW: number): (number | null)[] {
  const fs = faceEntry.w / face.width;
  const fTop = faceEntry.cy - (face.height * fs) / 2, fLeft = faceEntry.cx - faceEntry.w / 2;
  const hs = hair.w / hairW, hLeft = hair.cx - hair.w / 2;
  return [...Array(hairW).keys()].map((x) => {
    const fx = Math.floor((hLeft + (x + 0.5) * hs - fLeft) / fs);
    if (fx < 0 || fx >= face.width) return null;
    for (let y = 0; y < face.height; y++) if (face.rgba[(y * face.width + fx) * 4 + 3] > OPAQUE) return fTop + y * fs;
    return null;
  });
}

/**
 * Reads layout.json (as written by `parts place`) and writes hair_back.png in `partsDir` from hair_front.png with the base filled behind the head (see `fillTuftBase`). hair_front.png is not changed.
 * Returns the number of pixels painted.
 */
export async function fixTuftDir(partsDir: string, layoutFile: string): Promise<number> {
  const { layout } = JSON.parse(fs.readFileSync(layoutFile, 'utf8')) as { layout: Record<string, LayoutEntry> };
  const faceEntry = layout.face, hairEntry = layout.hair_front;
  if (!faceEntry || !hairEntry) throw new Error('layout has no face or hair_front entry');
  const img = await loadPng(path.join(partsDir, 'hair_front.png'));
  const file = path.join(partsDir, 'hair_back.png');
  const floor = tuftFloor(crownRows(await loadPng(path.join(partsDir, 'face.png')), faceEntry, hairEntry, img.width), hairEntry, img.height);
  const n = fillTuftBase(img, floor);
  if (n) await sharp(Buffer.from(img.rgba), { raw: { width: img.width, height: img.height, channels: 4 } }).png().toFile(file);
  return n;
}
