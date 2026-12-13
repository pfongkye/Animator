import path from 'node:path';
import sharp from 'sharp';
import { loadPng } from './check-dir.js';
import type { PartImage } from './checks.js';

/** Alpha above which a pixel counts as opaque (the threshold of Iki's measure_layers). */
const OPAQUE = 8;
/** Pixels with red at least this are body colour, not the dark outline. Chosen: 200. */
const BODY_RED_MIN = 200;

/**
 * Rows the fill may add per column of distance from the first or last opaque column. Chosen: 20. A full height fill in the outermost column makes the part edge
 * 56 % opaque, which `measure_layers` reports as cut-off art. At slope 20 the corners of the fill are slanted and the edge columns keep their drawn height.
 */
export const TUFT_EDGE_SLOPE = 20;

/**
 * Fills the notches under the strands of `hair_front.png`. The part ends in a pointed strand at the centre column, and the columns to its sides end up to 48 px higher,
 * so the background shows between the tuft and the head outline. Every column with opaque pixels is extended from its last opaque row down to the last opaque row of
 * the centre column (the row `baseY` of `parts place` is measured from), down to a floor that rises TUFT_EDGE_SLOPE rows per column from the last opaque row of the outermost columns, with one colour: the mean of the opaque pixels whose red is at least BODY_RED_MIN.
 * The centre column does not change, so `baseY` and the placement stay as they are. A second run changes 0 px. Returns the number of pixels painted.
 */
export function fillTuftBase(img: PartImage): number {
  const { rgba, width: w, height: h } = img;
  const a = (x: number, y: number) => rgba[(y * w + x) * 4 + 3];
  const last = (x: number) => { for (let y = h - 1; y >= 0; y--) if (a(x, y) > OPAQUE) return y; return -1; };
  const target = last(Math.floor(w / 2));
  if (target < 0) return 0;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < w * h; i++) {
    if (rgba[i * 4 + 3] > OPAQUE && rgba[i * 4] >= BODY_RED_MIN) { r += rgba[i * 4]; g += rgba[i * 4 + 1]; b += rgba[i * 4 + 2]; n++; }
  }
  if (!n) return 0;
  const fill = [Math.round(r / n), Math.round(g / n), Math.round(b / n), 255];
  const cols = [...Array(w).keys()].filter((x) => last(x) >= 0);
  const first = cols[0], end = cols[cols.length - 1];
  let changed = 0;
  for (const x of cols) {
    const l = last(x);
    const bottom = Math.min(target, last(first) + TUFT_EDGE_SLOPE * (x - first), last(end) + TUFT_EDGE_SLOPE * (end - x));
    for (let y = l + 1; y <= bottom; y++) { rgba.set(fill, (y * w + x) * 4); changed++; }
  }
  return changed;
}

/** Rewrites hair_front.png in `partsDir` with the notches filled (see `fillTuftBase`). Returns the number of pixels painted. */
export async function fixTuftDir(partsDir: string): Promise<number> {
  const file = path.join(partsDir, 'hair_front.png');
  const img = await loadPng(file);
  const n = fillTuftBase(img);
  if (n) await sharp(Buffer.from(img.rgba), { raw: { width: img.width, height: img.height, channels: 4 } }).png().toFile(file);
  return n;
}
