// Pixel core of the edit tools. No DOM, so vitest runs it in node.
// An image is straight (not premultiplied) RGBA, 4 bytes per pixel, row by row.

export interface Img { width: number; height: number; data: Uint8ClampedArray }
export type Colour = [number, number, number, number];

/** Ranges and defaults from the Edit tools table of specs/M1b-character-fix-ui.md. */
export const LIMITS = {
  size: { min: 1, max: 64, def: 8 },
  hardness: { min: 0, max: 100, def: 100 },
  opacity: { min: 1, max: 100, def: 100 },
  tolerance: { min: 0, max: 255, def: 32 },
} as const;

export interface Brush { size: number; hardness: number; opacity: number }
export const DEFAULT_BRUSH: Brush = { size: LIMITS.size.def, hardness: LIMITS.hardness.def, opacity: LIMITS.opacity.def };

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function makeImg(width: number, height: number, data?: Uint8ClampedArray): Img {
  return { width, height, data: data ?? new Uint8ClampedArray(width * height * 4) };
}
export const cloneImg = (img: Img): Img => ({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) });

export function pixelAt(img: Img, x: number, y: number): Colour {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

/** Colour distance (chosen): the largest absolute difference over the R, G, B and A channels. 0 to 255. */
export function colourDistance(a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number): number {
  return Math.max(Math.abs(a[ai] - b[bi]), Math.abs(a[ai + 1] - b[bi + 1]), Math.abs(a[ai + 2] - b[bi + 2]), Math.abs(a[ai + 3] - b[bi + 3]));
}

/** Mirror across the vertical axis through the part centre. */
export const mirrorX = (x: number, width: number) => width - 1 - x;

/**
 * The 4-connected pixels whose colour distance to the pixel at (x, y) is at most `tolerance`.
 * With `limit`, only pixels where limit is non-zero take part (the region cannot cross outside it).
 * Returns a mask (255 in the region). Empty when (x, y) is outside the image or outside `limit`.
 */
export function floodMask(img: Img, x: number, y: number, tolerance: number, limit?: Uint8Array): Uint8Array {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(w * h);
  if (x < 0 || y < 0 || x >= w || y >= h || (limit && !limit[y * w + x])) return out;
  const seed = (y * w + x) * 4;
  const ref = [data[seed], data[seed + 1], data[seed + 2], data[seed + 3]];
  const inside = (p: number) => !out[p] && (!limit || limit[p] !== 0) && colourDistance(data, p * 4, ref, 0) <= tolerance;
  const stack = [y * w + x];
  out[stack[0]] = 255;
  while (stack.length) {
    const p = stack.pop()!;
    const px = p % w;
    const near = [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < w * (h - 1) ? p + w : -1];
    for (const q of near) if (q >= 0 && inside(q)) { out[q] = 255; stack.push(q); }
  }
  return out;
}

/** Bucket fill: sets every pixel of the flood region to `colour`. With mirror, also fills from the mirrored seed. Returns the changed-pixel mask. */
export function bucketFill(img: Img, x: number, y: number, tolerance: number, colour: Colour, opts: { limit?: Uint8Array; mirror?: boolean } = {}): Uint8Array {
  const seeds: [number, number][] = [[x, y]];
  if (opts.mirror) seeds.push([mirrorX(x, img.width), y]);
  // Regions are found before any pixel changes, so the mirrored fill sees the original colours.
  const regions = seeds.map(([sx, sy]) => floodMask(img, sx, sy, tolerance, opts.limit));
  const region = new Uint8Array(img.width * img.height);
  for (const r of regions) for (let i = 0; i < r.length; i++) if (r[i]) region[i] = 255;
  for (let i = 0; i < region.length; i++) if (region[i]) img.data.set(colour, i * 4);
  return region;
}

/** Coverage 0..1 of one brush stamp at pixel distance r from the stamp centre. */
function coverage(r: number, radius: number, hardness: number): number {
  if (r > radius) return 0;
  const inner = radius * hardness / 100;
  if (r <= inner) return 1;
  return (radius - r) / (radius - inner);
}

/**
 * Paints or erases one stroke. `points` are pixel coordinates; consecutive points are joined by stamps every 0.5 px.
 * A pixel takes the largest coverage of all stamps of the stroke, so opacity does not build up inside one stroke.
 * `limit` (a selection mask) keeps every change inside it. With mirror the stroke is repeated across the axis x -> width - 1 - x.
 */
export function stroke(img: Img, points: [number, number][], mode: 'paint' | 'erase', brush: Brush, colour: Colour, opts: { limit?: Uint8Array; mirror?: boolean } = {}): void {
  const { width: w, height: h, data } = img;
  const radius = Math.max(brush.size / 2, 0.5);
  const cov = new Float32Array(w * h);
  const stamp = (cx: number, cy: number) => {
    const x0 = Math.max(0, Math.floor(cx - radius)), x1 = Math.min(w - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius)), y1 = Math.min(h - 1, Math.ceil(cy + radius));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const c = coverage(Math.hypot(x - cx, y - cy), radius, brush.hardness);
      if (c > cov[y * w + x]) cov[y * w + x] = c;
    }
  };
  const run = (pts: [number, number][]) => {
    if (pts.length === 1) stamp(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
      for (let k = 0; k <= n; k++) stamp(ax + (bx - ax) * k / n, ay + (by - ay) * k / n);
    }
  };
  run(points);
  if (opts.mirror) run(points.map(([x, y]) => [mirrorX(x, w), y] as [number, number]));
  const op = brush.opacity / 100;
  for (let p = 0; p < w * h; p++) {
    if (cov[p] === 0 || (opts.limit && !opts.limit[p])) continue;
    const i = p * 4;
    if (mode === 'erase') {
      const a = data[i + 3] * (1 - cov[p] * op);
      if (Math.round(a) === 0) data.set([0, 0, 0, 0], i);
      else data[i + 3] = a;
    } else {
      const ac = cov[p] * op * (colour[3] / 255);
      const sa = data[i + 3] / 255;
      const oa = ac + sa * (1 - ac);
      if (oa === 0) continue;
      for (let c = 0; c < 3; c++) data[i + c] = (colour[c] * ac + data[i + c] * sa * (1 - ac)) / oa;
      data[i + 3] = oa * 255;
    }
  }
}
