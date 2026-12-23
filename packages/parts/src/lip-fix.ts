import path from 'node:path';
import sharp from 'sharp';
import { loadPng } from './check-dir.js';
import type { PartImage } from './checks.js';
import type { Canvas } from './mouth-fixes.js';

/** Rows and columns of face.png, as fractions, where the muzzle under the mouth is sampled. Chosen from the fox face plate. */
const MUZZLE_ROWS = [0.72, 0.9] as const;
const MUZZLE_COLS = [0.4, 0.6] as const;
/** Luma at or above which a face pixel counts as muzzle, not fur or outline. Chosen: the fox cream is 240 and over, the orange 134. */
const MUZZLE_MIN_LUMA = 180;

const luma = (d: Uint8Array, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Median colour of the light, fully opaque pixels in the lower middle of the face plate. Throws when there is none. */
export function muzzleColour(face: PartImage): [number, number, number] {
  const { rgba, width: W, height: H } = face;
  const ch: number[][] = [[], [], []];
  for (let y = Math.round(H * MUZZLE_ROWS[0]); y < Math.round(H * MUZZLE_ROWS[1]); y++) {
    for (let x = Math.round(W * MUZZLE_COLS[0]); x < Math.round(W * MUZZLE_COLS[1]); x++) {
      const i = (y * W + x) * 4;
      if (rgba[i + 3] < 255 || luma(rgba, i) < MUZZLE_MIN_LUMA) continue;
      for (let c = 0; c < 3; c++) ch[c].push(rgba[i + c]);
    }
  }
  if (!ch[0].length) throw new Error('face.png: no muzzle colour (no light pixel in the lower middle of the face)');
  return ch.map((v) => v.sort((a, b) => a - b)[v.length >> 1]) as [number, number, number];
}

/**
 * A keyed mouth whose lower lip floats under the outline gives Iki a lower lip with a gap above it, which shows as a
 * crescent under the closed mouth. Fills the gap between the outline's lowest pixel and the piece under it, column by
 * column, and paints the gap and every such piece `skin`. Iki needs that skin under the opening ("no lip_lower after
 * the split"), so the piece is joined, not removed. Returns the number of pixels changed.
 */
export function joinLowerLip(p: Canvas, skin: readonly number[]): number {
  const { rgba, w: W, h: H } = p;
  const n = W * H;
  const opaque = (q: number) => rgba[q * 4 + 3] > 0;
  const label = new Int32Array(n).fill(-1);
  const sizes: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!opaque(i) || label[i] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    const stack = [i];
    label[i] = id;
    while (stack.length) {
      const q = stack.pop()!;
      size++;
      const x = q % W, y = (q / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const r = Y * W + X;
        if (label[r] < 0 && opaque(r)) { label[r] = id; stack.push(r); }
      }
    }
    sizes.push(size);
  }
  if (sizes.length < 2) return 0;
  const outline = sizes.indexOf(Math.max(...sizes));
  const pieces = new Set<number>();
  const gap: number[] = [];
  for (let x = 0; x < W; x++) {
    let last = -1;
    for (let y = 0; y < H; y++) if (label[y * W + x] === outline) last = y;
    if (last < 0) continue;
    let y = last + 1;
    while (y < H && !opaque(y * W + x)) y++;
    if (y >= H || label[y * W + x] === outline) continue;
    pieces.add(label[y * W + x]);
    for (let k = last + 1; k < y; k++) gap.push(k * W + x);
  }
  let changed = 0;
  const paint = (q: number, alpha: number) => {
    const i = q * 4;
    if (rgba[i] === skin[0] && rgba[i + 1] === skin[1] && rgba[i + 2] === skin[2] && rgba[i + 3] === alpha) return;
    rgba.set([skin[0], skin[1], skin[2], alpha], i);
    changed++;
  };
  for (const q of gap) paint(q, 255);
  for (let q = 0; q < n; q++) if (pieces.has(label[q])) paint(q, 255);
  return changed;
}

/** Rewrites mouth_keyed.png in `partsDir` with its floating lower lip joined and painted the colour of face.png's muzzle. Returns the number of pixels changed. */
export async function fixLowerLipDir(partsDir: string): Promise<number> {
  const file = path.join(partsDir, 'mouth_keyed.png');
  const img = await loadPng(file);
  const skin = muzzleColour(await loadPng(path.join(partsDir, 'face.png')));
  const n = joinLowerLip({ rgba: img.rgba, w: img.width, h: img.height, x0: 0, y0: 0 }, skin);
  if (n) await sharp(Buffer.from(img.rgba), { raw: { width: img.width, height: img.height, channels: 4 } }).png().toFile(file);
  return n;
}
