/** Pixel fixes shared by `parts detect` (opt-in flags) and `parts fix`. Values are for a 1024x1024 sheet. */

/** Width of the edge band, in px. Despill and the interior-no-outline rule only look inside it. */
export const EDGE_BAND = 3;
/** Transparent pad around every crop, in px. */
export const CROP_PAD = 2;
/** mouth_keyed: width of the strip cleared at each end of the mouth outline, in px. */
export const FLICK_W = 14;
/** mouth_keyed: outline width the four FLICK_ sizes are tuned for, in px. Sheet 1 mouth is 275 px wide. Wider mouths scale the FLICK_ sizes by width over this. */
export const FLICK_REF_WIDTH = 275;
/** mouth_keyed: length of the corner arm cleared near the top, in px. */
export const FLICK_ARM = 32;
/** mouth_keyed: height of the corner arm band, in px. */
export const FLICK_TOP = 14;
/** mouth_keyed: rows from the top of the mouth the flick fix looks at, in px. */
export const FLICK_SPAN = 40;
/** mouth_interior: erosion steps that remove the leftover outline, in px. */
export const ERODE = 7;
/** mouth_interior: rows copied above the cleaned top edge, in px. */
export const PAD_TOP = 14;

export const scaled = (px: number, k: number) => Math.max(1, Math.round(px * k));

export interface Canvas { rgba: Uint8Array; w: number; h: number; x0: number; y0: number }

/** Sets alpha to 0 on opaque components under minPx pixels. */
export function dropSpecks(p: Canvas, minPx: number): void {
  const { rgba, w, h } = p;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = rgba[i * 4 + 3] >= 128 ? 1 : 0;
  const seen = new Uint8Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !mask[s]) continue;
    const stack = [s], pixels: number[] = [];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      pixels.push(c);
      const x = c % w, y = (c / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (mask[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
    }
    if (pixels.length < minPx) for (const i of pixels) rgba[i * 4 + 3] = 0;
  }
}

/**
 * Clears the hook flicks at the corners of mouth_keyed (hand-cut fix 1 of lab/chars/fox-parts/cut-parts.mjs).
 * The four FLICK_ sizes are multiplied by the larger of the sheet scale and the mouth outline width over FLICK_REF_WIDTH.
 * The width is the full opaque width, hooks included, read before dropSpecks. dropSpecks has to run after this trim,
 * because it cleans the pieces the trim cuts off, so the width cannot be read after it. Measured on the redrawn mouth:
 * 597 px before and after dropSpecks, factor 597 / 275 = 2.17.
 */
export function trimFlicks(p: Canvas, k: number): void {
  let ox0 = p.w, ox1 = -1;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    if (p.rgba[(y * p.w + x) * 4 + 3] > 128) { ox0 = Math.min(ox0, x); ox1 = Math.max(ox1, x); }
  }
  if (ox1 < 0) return;
  const m = Math.max(k, (ox1 - ox0 + 1) / FLICK_REF_WIDTH);
  const flickW = scaled(FLICK_W, m), arm = scaled(FLICK_ARM, m), armTop = scaled(FLICK_TOP, m), span = scaled(FLICK_SPAN, m);
  let x0 = p.w, x1 = 0, top = p.h;
  for (let y = 0; y < p.h && y < top + span; y++) for (let x = 0; x < p.w; x++) {
    if (p.rgba[(y * p.w + x) * 4 + 3] > 128) { top = Math.min(top, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  }
  for (let y = top; y < top + span && y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const dl = x - x0, dr = x1 - x;
    if (Math.min(dl, dr) < flickW || (Math.min(dl, dr) < arm && y - top < armTop)) p.rgba[(y * p.w + x) * 4 + 3] = 0;
  }
}

/**
 * Erodes the leftover outline off mouth_interior, regrows the colours, fills the bbox and pads the top
 * (hand-cut fixes 2 to 4 of lab/chars/fox-parts/cut-parts.mjs).
 * Returns a canvas PAD_TOP rows taller at the top, so the padded rows never reach the canvas edge.
 */
export function cleanInterior(src: Canvas, k: number): Canvas {
  const erode = scaled(ERODE, k), padTop = scaled(PAD_TOP, k);
  const w = src.w, h = src.h + padTop, n = w * h;
  const rgba = new Uint8Array(n * 4);
  rgba.set(src.rgba, padTop * w * 4);
  const p: Canvas = { rgba, w, h, x0: src.x0, y0: src.y0 - padTop };
  let solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) solid[i] = rgba[i * 4 + 3] > 128 ? 1 : 0;
  const orig = solid.slice();
  for (let it = 0; it < erode; it++) {
    const nx = solid.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (solid[i] && !(solid[i - 1] && solid[i + 1] && solid[i - w] && solid[i + w])) nx[i] = 0;
    }
    solid = nx;
  }
  for (let it = 0; it < erode + 3; it++) {
    const nx = solid.slice(), add: [number, number][] = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (solid[i]) continue;
      const nb = [i - 1, i + 1, i - w, i + w].filter((j) => solid[j]);
      if (nb.length) add.push([i, nb[0]]);
    }
    for (const [i, j] of add) { for (let c = 0; c < 3; c++) rgba[i * 4 + c] = rgba[j * 4 + c]; nx[i] = 1; }
    solid = nx;
  }
  let bx0 = w, by0 = h, bx1 = 0, by1 = 0;
  for (let i = 0; i < n; i++) if (orig[i]) {
    const x = i % w, y = (i / w) | 0;
    bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y);
  }
  for (let it = 0; it < Math.max(w, h); it++) {
    const add: [number, number][] = [];
    for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
      const i = y * w + x;
      if (solid[i]) continue;
      const j = [x > bx0 ? i - 1 : -1, x < bx1 ? i + 1 : -1, y > by0 ? i - w : -1, y < by1 ? i + w : -1].find((c) => c >= 0 && solid[c]);
      if (j !== undefined) add.push([i, j]);
    }
    if (!add.length) break;
    for (const [i, j] of add) { for (let c = 0; c < 3; c++) rgba[i * 4 + c] = rgba[j * 4 + c]; solid[i] = 1; }
  }
  for (let i = 0; i < n; i++) rgba[i * 4 + 3] = solid[i] ? 255 : 0;
  for (let x = bx0; x <= bx1; x++) for (let j = 1; j <= padTop; j++) {
    if (by0 - j < 0) break;
    const d = ((by0 - j) * w + x) * 4, s = (by0 * w + x) * 4;
    for (let c = 0; c < 4; c++) rgba[d + c] = rgba[s + c];
  }
  return p;
}

/** Crops to the pixels with alpha above 8, then adds pad. Returns null when nothing is left. x and y are the new origin in canvas coordinates plus the canvas origin. */
export function trimAndPad(p: Canvas, pad: number): { rgba: Uint8Array; width: number; height: number; x: number; y: number } | null {
  const { rgba, w, h } = p;
  let tx0 = w, ty0 = h, tx1 = -1, ty1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] > 8) {
    if (x < tx0) tx0 = x; if (x > tx1) tx1 = x; if (y < ty0) ty0 = y; if (y > ty1) ty1 = y;
  }
  if (tx1 < 0) return null;
  // The pad is clipped at the canvas edge, so art that runs off the sheet keeps touching the crop edge.
  const ox0 = Math.max(0, tx0 - pad), oy0 = Math.max(0, ty0 - pad);
  const ox1 = Math.min(w, tx1 + 1 + pad), oy1 = Math.min(h, ty1 + 1 + pad);
  const ow = ox1 - ox0, oh = oy1 - oy0;
  const out = new Uint8Array(ow * oh * 4);
  for (let y = 0; y < oh; y++) {
    const s = ((y + oy0) * w + ox0) * 4;
    out.set(rgba.subarray(s, s + ow * 4), y * ow * 4);
  }
  return { rgba: out, width: ow, height: oh, x: p.x0 + ox0, y: p.y0 + oy0 };
}

/** mouth_interior: a pixel counts as teeth when red, green and blue are all at or above this. */
export const TEETH_LIGHT_MIN = 200;
/** mouth_interior: the teeth band is the rows where at least this share of the widest light row is light. */
export const TEETH_ROW_SHARE = 0.5;
/** mouth_interior: a pixel is the dark interior when its luminance is under this. Chosen 110 (fox-parts-v3 interior: 68). */
export const TEETH_DARK_MAX = 110;
/** mouth_interior: tallest teeth band, as a share of the part width. Chosen 0.07 (fox-parts-v3: 18 of 260 rows, from 34). */
export const TEETH_MAX_HEIGHT = 0.07;

/**
 * Shortens the teeth band at the top of mouth_interior so the dark interior shows under the teeth at a small opening.
 * Iki cuts `mouth_teeth` from the light band and clips it to `mouth_inner`. It has keyforms at MouthOpenY 0 and 1 only, so
 * at 0.3 it already shows at nearly full height and fills the whole opening with flat white. A band of at most
 * TEETH_MAX_HEIGHT of the part width leaves part of the opening dark at 0.3. Pixels from the limit down to the first dark pixel of the column
 * (the pale rows under the band included) take one colour, the mean of those dark pixels. A band at or under the limit is not changed,
 * so the fix can run twice. Returns the number of pixels changed.
 */
export function limitTeeth(p: Canvas): number {
  const { rgba, w, h } = p;
  const light = (i: number) => rgba[i + 3] >= 128 && rgba[i] >= TEETH_LIGHT_MIN && rgba[i + 1] >= TEETH_LIGHT_MIN && rgba[i + 2] >= TEETH_LIGHT_MIN;
  const counts: number[] = [];
  for (let y = 0; y < h; y++) { let n = 0; for (let x = 0; x < w; x++) if (light((y * w + x) * 4)) n++; counts.push(n); }
  const peak = Math.max(...counts);
  if (!peak) return 0;
  const rows = counts.map((n) => n >= peak * TEETH_ROW_SHARE);
  const top = rows.indexOf(true);
  let bottom = top;
  while (bottom + 1 < h && rows[bottom + 1]) bottom++;
  const limit = Math.round(w * TEETH_MAX_HEIGHT);
  if (bottom - top + 1 <= limit) return 0;
  const cut = top + limit;
  const lum = (i: number) => 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  // Per column: the first opaque pixel under the cut with luminance under TEETH_DARK_MAX is the dark interior.
  const srcs: number[] = [];
  for (let x = 0; x < w; x++) {
    srcs.push(-1);
    for (let y = cut; y < h; y++) { const i = (y * w + x) * 4; if (rgba[i + 3] >= 128 && lum(i) < TEETH_DARK_MAX) { srcs[x] = y; break; } }
  }
  // One colour for the whole fill, the mean of those pixels. Per column colours leave streaks.
  const mean = [0, 0, 0];
  let n = 0;
  srcs.forEach((y, x) => { if (y < 0) return; for (let c = 0; c < 3; c++) mean[c] += rgba[(y * w + x) * 4 + c]; n++; });
  if (!n) return 0;
  const fill = mean.map((v) => Math.round(v / n));
  let changed = 0;
  for (let x = 0; x < w; x++) {
    if (srcs[x] < 0) continue;
    for (let y = cut; y < srcs[x]; y++) {
      const d = (y * w + x) * 4;
      if (rgba[d + 3] < 128) continue;
      for (let c = 0; c < 3; c++) rgba[d + c] = fill[c];
      changed++;
    }
  }
  return changed;
}
