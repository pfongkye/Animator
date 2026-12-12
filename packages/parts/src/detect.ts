import sharp from 'sharp';
import type { Label } from '../labels.js';
import { classify, type Features } from './classify.js';
import { EDGE_BAND, CROP_PAD, scaled, trimFlicks, dropSpecks, cleanInterior, trimAndPad, type Canvas } from './mouth-fixes.js';
import type { DetectOptions, DetectResult, DetectedPart, ImageInput, PartCrop, RawImage } from './types.js';

// Alpha ramp from distance to the background color. JPEG noise sits below LO, real art above HI.
// Same values as lab/chars/fox-parts/cut-parts.mjs.
const LO = 60;
const HI = 200;
const MASK_ALPHA = 0.5; // pixels at or above this alpha seed components
const OWN_RADIUS = 2; // fringe pixels this close to a part's mask belong to it
/** Side length of the sheets the px constants and classifier rules were tuned on. */
export const REFERENCE_SIZE = 1024;

/** Scale of a sheet: sqrt(width * height) over REFERENCE_SIZE. 1 for the two 1024x1024 test sheets. */
export function sheetScale(width: number, height: number): number {
  return Math.sqrt(width * height) / REFERENCE_SIZE;
}

async function load(input: ImageInput): Promise<RawImage> {
  if (typeof input === 'object' && !(input instanceof Uint8Array)) return input;
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: 3 };
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  return values[values.length >> 1];
}

/** Median color of the one-pixel image border, per channel. */
export function estimateBackground(img: RawImage): [number, number, number] {
  const { data, width: W, height: H, channels: C } = img;
  const ch: number[][] = [[], [], []];
  const take = (x: number, y: number) => {
    const i = (y * W + x) * C;
    for (let k = 0; k < 3; k++) ch[k].push(data[i + k]);
  };
  for (let x = 0; x < W; x++) { take(x, 0); take(x, H - 1); }
  for (let y = 1; y < H - 1; y++) { take(0, y); take(W - 1, y); }
  return [median(ch[0]), median(ch[1]), median(ch[2])];
}

interface Component {
  pixels: number[]; // pixel indices
  x0: number; y0: number; x1: number; y1: number; // inclusive
}

function components(mask: Uint8Array, W: number, H: number): Component[] {
  const seen = new Uint8Array(W * H);
  const out: Component[] = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || !mask[s]) continue;
    const stack = [s];
    const pixels: number[] = [];
    seen[s] = 1;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    while (stack.length) {
      const c = stack.pop()!;
      pixels.push(c);
      const x = c % W, y = (c / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (mask[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
    }
    out.push({ pixels, x0, y0, x1, y1 });
  }
  return out;
}

function bboxGap(a: Component, b: Component): number {
  const dx = Math.max(0, a.x0 - b.x1 - 1, b.x0 - a.x1 - 1);
  const dy = Math.max(0, a.y0 - b.y1 - 1, b.y0 - a.y1 - 1);
  return Math.max(dx, dy);
}

// Joins a small detached piece (lower-lip arc, nose line) to the bigger part it hangs from.
function mergeComponents(comps: Component[], gap: number, maxRatio: number, W: number, H: number): Component[] {
  // Label grid: component index + 1 per pixel, 0 for none.
  const grid = new Int32Array(W * H);
  comps.forEach((c, i) => { for (const p of c.pixels) grid[p] = i + 1; });
  // True when a pixel of `a` lies within `gap` px (Chebyshev) of a pixel of `b`.
  const near = (a: number, b: number): boolean => {
    for (const p of comps[a].pixels) {
      const x = p % W, y = (p / W) | 0;
      for (let dy = -gap; dy <= gap; dy++) for (let dx = -gap; dx <= gap; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && grid[ny * W + nx] === b + 1) return true;
      }
    }
    return false;
  };
  const parent = comps.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < comps.length; i++) for (let j = i + 1; j < comps.length; j++) {
    const small = Math.min(comps[i].pixels.length, comps[j].pixels.length);
    const big = Math.max(comps[i].pixels.length, comps[j].pixels.length);
    if (small > maxRatio * big || bboxGap(comps[i], comps[j]) > gap) continue;
    const [s, b] = comps[i].pixels.length <= comps[j].pixels.length ? [i, j] : [j, i];
    if (near(s, b)) parent[find(i)] = find(j);
  }
  const groups = new Map<number, Component>();
  comps.forEach((c, i) => {
    const r = find(i);
    const g = groups.get(r);
    if (!g) { groups.set(r, { ...c, pixels: c.pixels.slice() }); return; }
    for (const p of c.pixels) g.pixels.push(p);
    g.x0 = Math.min(g.x0, c.x0); g.y0 = Math.min(g.y0, c.y0);
    g.x1 = Math.max(g.x1, c.x1); g.y1 = Math.max(g.y1, c.y1);
  });
  return [...groups.values()];
}

/** Finds the parts on a sheet and cuts one transparent crop per part. */
export async function detectPartsWithCrops(input: ImageInput, options: DetectOptions = {}): Promise<DetectResult> {
  const img = await load(input);
  const { data, width: W, height: H, channels: C } = img;
  // Pixel sizes are given for a 1024x1024 sheet. k converts them to this sheet.
  const k = options.scale ?? sheetScale(W, H);
  const minArea = options.minArea ?? Math.max(1, Math.round(40 * k * k));
  const mergeGap = options.mergeGap ?? scaled(20, k);
  const mergeRatio = options.mergeMaxAreaRatio ?? 0.25;
  const band = scaled(EDGE_BAND, k), ownRadius = scaled(OWN_RADIUS, k), pad = scaled(CROP_PAD, k);
  const bg = options.background ?? estimateBackground(img);

  // Alpha per pixel.
  const alpha = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) {
    const i = p * C;
    const d = Math.hypot(data[i] - bg[0], data[i + 1] - bg[1], data[i + 2] - bg[2]);
    alpha[p] = Math.max(0, Math.min(1, (d - LO) / (HI - LO)));
  }
  const mask = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) mask[p] = alpha[p] >= MASK_ALPHA ? 1 : 0;

  let comps = components(mask, W, H).filter((c) => c.pixels.length >= minArea);
  comps = mergeComponents(comps, mergeGap, mergeRatio, W, H);

  const magentaBg = bg[0] > 128 && bg[2] > 128 && bg[1] < 128;

  const items: { label: Label; confidence: number; x: number; y: number; part: Omit<PartCrop, 'id'>; bbox: DetectedPart['bbox'] }[] = [];
  for (const c of comps) {
    // Features from the mask pixels.
    let r = 0, g = 0, b = 0, white = 0, green = 0, dark = 0;
    for (const p of c.pixels) {
      const R = data[p * C], G = data[p * C + 1], B = data[p * C + 2];
      r += R; g += G; b += B;
      if (Math.min(R, G, B) > 200) white++;
      if (G > R + 30 && G > B + 30) green++;
      if (Math.max(R, G, B) < 70) dark++;
    }
    const n = c.pixels.length;
    const width = c.x1 - c.x0 + 1, height = c.y1 - c.y0 + 1;
    const features: Features = {
      area: n / (k * k), width: width / k, height: height / k, aspect: width / height, fill: n / (width * height),
      r: r / n, g: g / n, b: b / n, white: white / n, green: green / n, dark: dark / n,
    };
    const { label, confidence } = classify(features);

    // Canvas: the component bbox plus room for fringe pixels and the pad.
    const m = ownRadius + pad + 2;
    const cx0 = Math.max(0, c.x0 - m), cy0 = Math.max(0, c.y0 - m);
    const cx1 = Math.min(W, c.x1 + 1 + m), cy1 = Math.min(H, c.y1 + 1 + m);
    const w = cx1 - cx0, h = cy1 - cy0;
    const own = new Uint8Array(w * h);
    for (const p of c.pixels) {
      const px = (p % W) - cx0, py = ((p / W) | 0) - cy0;
      for (let dy = -ownRadius; dy <= ownRadius; dy++) for (let dx = -ownRadius; dx <= ownRadius; dx++) {
        const nx = px + dx, ny = py + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) own[ny * w + nx] = 1;
      }
    }
    // nearBg is 1 where a pixel outside this part's mask, or the canvas edge, lies within band px.
    // Only this part's own mask counts, so neighbors and dropped specks do not change the crop.
    const inMask = new Uint8Array(w * h);
    for (const p of c.pixels) inMask[(((p / W) | 0) - cy0) * w + (p % W) - cx0] = 1;
    const nearBg = new Uint8Array(w * h);
    {
      const tmp = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let hit = 0;
        for (let dx = -band; dx <= band && !hit; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w || !inMask[y * w + nx]) hit = 1;
        }
        tmp[y * w + x] = hit;
      }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let hit = 0;
        for (let dy = -band; dy <= band && !hit; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h || tmp[ny * w + x]) hit = 1;
        }
        nearBg[y * w + x] = hit;
      }
    }
    const despill = label !== 'mouth_interior'; // despill turns the pink tongue orange
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!own[y * w + x]) continue;
      const p = (y + cy0) * W + x + cx0, i = p * C, o = (y * w + x) * 4;
      const a = alpha[p];
      if (Math.round(a * 255) === 0) continue;
      let R = data[i], G = data[i + 1], B = data[i + 2];
      if (despill && a < 1) {
        R = (R - (1 - a) * bg[0]) / a; G = (G - (1 - a) * bg[1]) / a; B = (B - (1 - a) * bg[2]) / a;
      }
      if (despill && magentaBg && nearBg[y * w + x]) {
        const s = Math.min(R, B) - G;
        if (s > 0) { R -= s; B -= s; }
      }
      rgba[o] = Math.max(0, Math.min(255, R));
      rgba[o + 1] = Math.max(0, Math.min(255, G));
      rgba[o + 2] = Math.max(0, Math.min(255, B));
      rgba[o + 3] = Math.round(a * 255);
    }
    const canvas: Canvas = { rgba, w, h, x0: cx0, y0: cy0 };
    if (label === 'mouth_keyed' && options.trimMouthFlicks) {
      trimFlicks(canvas, k);
      dropSpecks(canvas, Math.max(1, Math.round(15 * k * k)));
    }

    let cut: Canvas = canvas;
    if (label === 'mouth_interior' && options.cleanMouthInterior) cut = cleanInterior(canvas, k);

    // Trim to alpha > 8, then pad. The crop may reach past the sheet edge when a fix added rows.
    const t = trimAndPad(cut, pad);
    if (!t) continue;
    items.push({
      label, confidence,
      x: t.x, y: t.y,
      part: { rgba: t.rgba, width: t.width, height: t.height },
      bbox: { x: t.x, y: t.y, width: t.width, height: t.height },
    });
  }

  // Reading order gives stable ids. Ids are the label, with _2, _3 for repeats.
  items.sort((a, b) => a.y - b.y || a.x - b.x);
  const used = new Map<string, number>();
  const parts: DetectedPart[] = [];
  const crops: PartCrop[] = [];
  for (const it of items) {
    const k = (used.get(it.label) ?? 0) + 1;
    used.set(it.label, k);
    const id = k === 1 ? it.label : `${it.label}_${k}`;
    parts.push({ id, bbox: it.bbox, label: it.label, confidence: it.confidence });
    crops.push({ id, ...it.part });
  }
  return { parts, crops };
}

/** Returns the part list only. */
export async function detectParts(input: ImageInput, options: DetectOptions = {}): Promise<DetectedPart[]> {
  return (await detectPartsWithCrops(input, options)).parts;
}
