// Selection masks. A mask is a Uint8Array of width * height, 255 for selected pixels, 0 otherwise.
import { floodMask, type Img } from './pixels.js';

export type SelectMode = 'replace' | 'add' | 'subtract';

export const emptyMask = (width: number, height: number) => new Uint8Array(width * height);
export const maskCount = (m: Uint8Array) => { let n = 0; for (let i = 0; i < m.length; i++) if (m[i]) n++; return n; };

/** Pixels from (x0, y0) to (x1, y1), corners in any order, both included. Clipped to the image. */
export function rectMask(width: number, height: number, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const m = emptyMask(width, height);
  const ax = Math.max(0, Math.min(x0, x1)), bx = Math.min(width - 1, Math.max(x0, x1));
  const ay = Math.max(0, Math.min(y0, y1)), by = Math.min(height - 1, Math.max(y0, y1));
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) m[y * width + x] = 255;
  return m;
}

/** The pixels whose centre (x + 0.5, y + 0.5) lies inside the polygon (even-odd rule). The outline closes by itself. */
export function lassoMask(width: number, height: number, poly: [number, number][]): Uint8Array {
  const m = emptyMask(width, height);
  if (poly.length < 3) return m;
  for (let y = 0; y < height; y++) {
    const cy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
      if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) xs.push(ax + (cy - ay) * (bx - ax) / (by - ay));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] - 0.5)), to = Math.min(width - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
      for (let x = from; x <= to; x++) m[y * width + x] = 255;
    }
  }
  return m;
}

/** Magic wand: the connected pixels within `tolerance` of the clicked pixel (colour distance as in pixels.ts). */
export const wandMask = (img: Img, x: number, y: number, tolerance: number): Uint8Array => floodMask(img, x, y, tolerance);

/** Combines a new shape with the current selection. Shift adds, Alt subtracts, otherwise the shape replaces it. */
export function combine(current: Uint8Array | undefined, shape: Uint8Array, mode: SelectMode): Uint8Array {
  if (mode === 'replace' || !current) return mode === 'subtract' ? new Uint8Array(shape.length) : shape;
  const out = new Uint8Array(current);
  for (let i = 0; i < out.length; i++) {
    if (mode === 'add' && shape[i]) out[i] = 255;
    if (mode === 'subtract' && shape[i]) out[i] = 0;
  }
  return out;
}

/** Bounding box of the selected pixels, or undefined when the mask is empty. */
export function maskBounds(m: Uint8Array, width: number): { x: number; y: number; w: number; h: number } | undefined {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0; i < m.length; i++) if (m[i]) {
    const x = i % width, y = (i - x) / width;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? undefined : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Unit edges between a selected and an unselected pixel (or the image border). Used to draw the outline. Each is [x, y, horizontal]. */
export function outlineEdges(m: Uint8Array, width: number, height: number): [number, number, boolean][] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && m[y * width + x] !== 0;
  const out: [number, number, boolean][] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!on(x, y)) continue;
    if (!on(x, y - 1)) out.push([x, y, true]);
    if (!on(x, y + 1)) out.push([x, y + 1, true]);
    if (!on(x - 1, y)) out.push([x, y, false]);
    if (!on(x + 1, y)) out.push([x + 1, y, false]);
  }
  return out;
}
