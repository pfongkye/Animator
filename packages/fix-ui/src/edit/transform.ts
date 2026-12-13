// Selection transforms. Every transform lifts the selected pixels into a clip, changes the clip,
// clears the old place and writes the clip back. Pixels are copied, never blended, so no new colour appears.
import type { Colour, Img } from './pixels.js';
import { maskBounds, rectMask } from './selection.js';

/** Selected pixels cut out of an image. (x, y) is the top-left corner in the image. mask is 255 where the clip has a pixel. */
export interface Clip { x: number; y: number; w: number; h: number; rgba: Uint8ClampedArray; mask: Uint8Array }

export function extractClip(img: Img, mask: Uint8Array): Clip | undefined {
  const b = maskBounds(mask, img.width);
  if (!b) return undefined;
  const clip: Clip = { x: b.x, y: b.y, w: b.w, h: b.h, rgba: new Uint8ClampedArray(b.w * b.h * 4), mask: new Uint8Array(b.w * b.h) };
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const s = (b.y + y) * img.width + b.x + x;
    if (!mask[s]) continue;
    clip.mask[y * b.w + x] = 255;
    clip.rgba.set(img.data.subarray(s * 4, s * 4 + 4), (y * b.w + x) * 4);
  }
  return clip;
}

/** Makes the masked pixels transparent (all four channels 0). */
export function clearMask(img: Img, mask: Uint8Array): void {
  for (let i = 0; i < mask.length; i++) if (mask[i]) img.data.set([0, 0, 0, 0], i * 4);
}

/** Writes the clip pixels into the image at the clip position plus (dx, dy). Pixels outside the image are lost. Returns the mask of the written pixels. */
export function pasteClip(img: Img, clip: Clip, dx = 0, dy = 0): Uint8Array {
  const out = new Uint8Array(img.width * img.height);
  for (let y = 0; y < clip.h; y++) for (let x = 0; x < clip.w; x++) {
    if (!clip.mask[y * clip.w + x]) continue;
    const ix = clip.x + dx + x, iy = clip.y + dy + y;
    if (ix < 0 || iy < 0 || ix >= img.width || iy >= img.height) continue;
    img.data.set(clip.rgba.subarray((y * clip.w + x) * 4, (y * clip.w + x) * 4 + 4), (iy * img.width + ix) * 4);
    out[iy * img.width + ix] = 255;
  }
  return out;
}

/** Applies `change` to the selected pixels. Returns the new selection, or undefined when the mask is empty. */
export function transformSelection(img: Img, mask: Uint8Array, change: (c: Clip) => Clip): Uint8Array | undefined {
  const clip = extractClip(img, mask);
  if (!clip) return undefined;
  clearMask(img, mask);
  return pasteClip(img, change(clip));
}

export const moveClip = (c: Clip, dx: number, dy: number): Clip => ({ ...c, x: c.x + Math.round(dx), y: c.y + Math.round(dy) });

export function flipClip(c: Clip, axis: 'h' | 'v'): Clip {
  const out: Clip = { ...c, rgba: new Uint8ClampedArray(c.rgba.length), mask: new Uint8Array(c.mask.length) };
  for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
    const sx = axis === 'h' ? c.w - 1 - x : x, sy = axis === 'v' ? c.h - 1 - y : y;
    out.mask[y * c.w + x] = c.mask[sy * c.w + sx];
    out.rgba.set(c.rgba.subarray((sy * c.w + sx) * 4, (sy * c.w + sx) * 4 + 4), (y * c.w + x) * 4);
  }
  return out;
}

/** Builds a clip of nw x nh pixels, each taken from the source pixel `from(i, j)` returns (or none). */
function resample(c: Clip, nx: number, ny: number, nw: number, nh: number, from: (i: number, j: number) => [number, number] | undefined): Clip {
  const out: Clip = { x: nx, y: ny, w: nw, h: nh, rgba: new Uint8ClampedArray(nw * nh * 4), mask: new Uint8Array(nw * nh) };
  for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) {
    const s = from(i, j);
    if (!s || s[0] < 0 || s[1] < 0 || s[0] >= c.w || s[1] >= c.h) continue;
    const sp = s[1] * c.w + s[0];
    if (!c.mask[sp]) continue;
    out.mask[j * nw + i] = 255;
    out.rgba.set(c.rgba.subarray(sp * 4, sp * 4 + 4), (j * nw + i) * 4);
  }
  return out;
}

/**
 * Rotates clockwise by `deg` degrees (whole degrees, negative turns the other way) around the centre of the clip box.
 * Multiples of 90 are exact. Other angles use nearest neighbour.
 */
export function rotateClip(c: Clip, deg: number): Clip {
  const d = ((Math.round(deg) % 360) + 360) % 360;
  if (d === 0) return c;
  if (d % 90 === 0) {
    const swap = d !== 180;
    const nw = swap ? c.h : c.w, nh = swap ? c.w : c.h;
    // trunc, not floor: four 90 degree turns then add up to a zero shift.
    const nx = c.x + (swap ? Math.trunc((c.w - c.h) / 2) : 0), ny = c.y + (swap ? Math.trunc((c.h - c.w) / 2) : 0);
    return resample(c, nx, ny, nw, nh, (i, j) => d === 90 ? [j, c.h - 1 - i] : d === 180 ? [c.w - 1 - i, c.h - 1 - j] : [c.w - 1 - j, i]);
  }
  const t = d * Math.PI / 180, cos = Math.cos(t), sin = Math.sin(t);
  const ex = Math.abs(c.w * cos) + Math.abs(c.h * sin), ey = Math.abs(c.w * sin) + Math.abs(c.h * cos);
  const nw = Math.max(1, Math.ceil(ex - 1e-9)), nh = Math.max(1, Math.ceil(ey - 1e-9));
  const nx = Math.round(c.x + c.w / 2 - nw / 2), ny = Math.round(c.y + c.h / 2 - nh / 2);
  return resample(c, nx, ny, nw, nh, (i, j) => {
    const vx = i + 0.5 - nw / 2, vy = j + 0.5 - nh / 2;
    return [Math.floor(vx * cos + vy * sin + c.w / 2), Math.floor(-vx * sin + vy * cos + c.h / 2)];
  });
}

/** Scales by `pct` percent (1 to 800) around the centre of the clip box, nearest neighbour. */
export function scaleClip(c: Clip, pct: number): Clip {
  const f = pct / 100;
  const nw = Math.max(1, Math.round(c.w * f)), nh = Math.max(1, Math.round(c.h * f));
  const nx = Math.round(c.x + c.w / 2 - nw / 2), ny = Math.round(c.y + c.h / 2 - nh / 2);
  return resample(c, nx, ny, nw, nh, (i, j) => [Math.min(c.w - 1, Math.floor((i + 0.5) * c.w / nw)), Math.min(c.h - 1, Math.floor((j + 0.5) * c.h / nh))]);
}

/** Sets the selected pixels to `colour`. */
export function fillMask(img: Img, mask: Uint8Array, colour: Colour): void {
  for (let i = 0; i < mask.length; i++) if (mask[i]) img.data.set(colour, i * 4);
}

/** The box of every pixel with alpha above 0, as a mask. This is what "the whole part" means when nothing is selected. Undefined for an empty image. */
export function partMask(img: Img): Uint8Array | undefined {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.data[(y * img.width + x) * 4 + 3] === 0) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? undefined : rectMask(img.width, img.height, x0, y0, x1, y1);
}
