import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { loadPng } from './check-dir.js';
import { CHIN_ORANGE_MIN } from './rules.js';
import type { PartImage } from './checks.js';
import type { LayoutEntry } from './place.js';

/** A pixel of the face plate that is orange fur, not cream muzzle: opaque and red over blue by CHIN_ORANGE_MIN or more. */
export const isOrange = (rgba: Uint8Array, i: number): boolean => rgba[i + 3] >= 128 && rgba[i] - rgba[i + 2] >= CHIN_ORANGE_MIN;

/** Opaque pixels of `face` that are orange and lie in rows y0 to y1 and columns x0 to x1 of the image. */
export function countOrange(face: PartImage, x0: number, y0: number, x1: number, y1: number): number {
  let n = 0;
  for (let y = Math.max(0, y0); y <= Math.min(face.height - 1, y1); y++)
    for (let x = Math.max(0, x0); x <= Math.min(face.width - 1, x1); x++) if (isOrange(face.rgba, (y * face.width + x) * 4)) n++;
  return n;
}

/** Canvas row of the first opaque pixel (the top of the lip outline) per mouth_keyed column, by canvas column. Columns with no green are absent. */
function lipTop(mouth: PartImage, entry: LayoutEntry): Map<number, number> {
  const s = entry.w / mouth.width;
  const left = entry.cx - entry.w / 2, top = entry.cy - (mouth.height * s) / 2;
  const tops = new Map<number, number>();
  for (let cx = Math.ceil(left); cx < left + entry.w; cx++) {
    const x = Math.min(mouth.width - 1, Math.floor((cx + 0.5 - left) / s));
    for (let y = 0; y < mouth.height; y++)
      if (mouth.rgba[(y * mouth.width + x) * 4 + 3] > 8) {
        tops.set(cx, top + y * s);
        break;
      }
  }
  return tops;
}

/**
 * Paints the orange V of the face plate cream where it lies under the closed lip line: every orange face pixel inside the
 * mouth's columns, below the lowest point of the mouth_keyed outline top (the lip line sags to that row in the closed pose)
 * and above the mouth bottom. Closed mouth poses show the V as a wedge, because the mouth interior that covers it at rest
 * has moved up. Each filled pixel takes the mean of the nearest non-orange pixel to its left and to its right in the same
 * row, so the cream gradient has no column streaks. Returns the number of pixels changed.
 */
export function fillChinV(face: PartImage, faceEntry: LayoutEntry, mouth: PartImage, mouthEntry: LayoutEntry): number {
  const s = faceEntry.w / face.width;
  const left = faceEntry.cx - faceEntry.w / 2, top = faceEntry.cy - (face.height * s) / 2;
  const tops = lipTop(mouth, mouthEntry);
  if (!tops.size) return 0;
  const lineLow = Math.max(...tops.values());
  const bottom = mouthEntry.cy + (mouth.height * mouthEntry.w) / mouth.width / 2;
  const inMouth = (u: number) => tops.has(Math.floor(left + (u + 0.5) * s));
  const at = (u: number, v: number) => (v * face.width + u) * 4;
  let changed = 0;
  for (let v = 0; v < face.height; v++) {
    const cy = top + (v + 0.5) * s;
    if (cy <= lineLow || cy > bottom) continue;
    for (let u = 0; u < face.width; u++) {
      if (!inMouth(u) || !isOrange(face.rgba, at(u, v))) continue;
      let l = u, r = u;
      while (l >= 0 && isOrange(face.rgba, at(l, v))) l--;
      while (r < face.width && isOrange(face.rgba, at(r, v))) r++;
      const srcs = [l >= 0 ? at(l, v) : -1, r < face.width ? at(r, v) : -1].filter((i) => i >= 0);
      if (!srcs.length) continue;
      for (let c = 0; c < 3; c++) face.rgba[at(u, v) + c] = Math.round(srcs.reduce((n, i) => n + face.rgba[i + c], 0) / srcs.length);
      changed++;
    }
  }
  return changed;
}

/** Reads layout.json (as written by `parts place`) and rewrites face.png in `partsDir` with the V filled. Returns the number of pixels changed. */
export async function fixChinDir(partsDir: string, layoutFile: string): Promise<number> {
  const { layout } = JSON.parse(fs.readFileSync(layoutFile, 'utf8')) as { layout: Record<string, LayoutEntry> };
  const faceEntry = layout.face, mouthEntry = layout.mouth_inner;
  if (!faceEntry || !mouthEntry) throw new Error('layout has no face or mouth_inner entry');
  const facePath = path.join(partsDir, 'face.png');
  const face = await loadPng(facePath);
  const n = fillChinV(face, faceEntry, await loadPng(path.join(partsDir, mouthEntry.src)), mouthEntry);
  if (n) await sharp(Buffer.from(face.rgba), { raw: { width: face.width, height: face.height, channels: 4 } }).png().toFile(facePath);
  return n;
}
