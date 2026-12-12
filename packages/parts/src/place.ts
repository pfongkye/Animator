import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

/** Head width over shoulder width. Chosen by the repository owner (specs/M1-placement.md, "Head and body ratio"). */
export const HEAD_TO_BODY_RATIO = 0.7;
/** Iki canvas, in px. */
export const CANVAS = { width: 1100, height: 1100 } as const;

type Pt = [number, number];
type Box = [number, number, number, number];

export interface Landmarks {
  eyes?: { L?: { box?: Box; iris?: { cx: number; cy: number; rx: number; ry: number } }; R?: { box?: Box; iris?: { cx: number; cy: number; rx: number; ry: number } } };
  brows?: { L?: { line?: Pt[]; halfWidth?: number }; R?: { line?: Pt[]; halfWidth?: number } };
  nose?: { box?: Box };
  mouth?: { box?: Box };
  frontHair?: Pt[];
  skull?: Pt[];
  neckTopY?: number;
}

export interface PartSize {
  width: number;
  height: number;
  /** Centre of mass of the pixels with alpha above 8, as a fraction of width and height. Read for eyewhite only. */
  mass?: { x: number; y: number };
}
/** Part sizes keyed by file name stem: face, eyewhite, iris, brow, nose, mouth_keyed, hair_front, body. */
export type PartSizes = Record<string, PartSize | undefined>;

export interface LayoutEntry { src: string; cx: number; cy: number; w: number }
export interface PlaceWarning { role: string; message: string }
export interface PlaceResult { layout: Record<string, LayoutEntry>; warnings: PlaceWarning[] }
export interface PlaceOptions {
  canvas?: { width: number; height: number };
  /** Body includes legs: keep the part height, top at neckTopY. Default false (waist-up). */
  fullBody?: boolean;
}

const extent = (pts: Pt[], i: 0 | 1): [number, number] => [Math.min(...pts.map((p) => p[i])), Math.max(...pts.map((p) => p[i]))];

/** Layout in canvas px for every role Iki's compose_layers_from_parts takes from the parts of `parts detect`. */
export function computeLayout(parts: PartSizes, landmarks: Landmarks, options: PlaceOptions = {}): PlaceResult {
  const canvas = options.canvas ?? CANVAS;
  const layout: Record<string, LayoutEntry> = {};
  const warnings: PlaceWarning[] = [];
  const warn = (role: string, message: string) => warnings.push({ role, message });
  const put = (role: string, stem: string, cx: number, cy: number, w: number): void => {
    layout[role] = { src: `${stem}.png`, cx: Math.round(cx), cy: Math.round(cy), w: Math.round(w) };
  };
  const has = (role: string, stem: string): boolean => {
    if (parts[stem]) return true;
    warn(role, `no part ${stem}.png`);
    return false;
  };
  const fromBox = (role: string, stem: string, box: Box | undefined): void => {
    if (!box) {
      warn(role, 'no landmark');
      return;
    }
    if (!has(role, stem)) return;
    put(role, stem, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2, box[2] - box[0]);
  };

  // Head: skull polygon.
  const skull = landmarks.skull;
  let headWidth = 0;
  let skullTop = 0;
  if (!skull?.length) warn('face', 'no landmark');
  else {
    const [x0, x1] = extent(skull, 0);
    const [y0, y1] = extent(skull, 1);
    headWidth = x1 - x0;
    skullTop = y0;
    if (has('face', 'face')) put('face', 'face', (x0 + x1) / 2, (y0 + y1) / 2, headWidth);
  }

  for (const side of ['L', 'R'] as const) {
    const eye = landmarks.eyes?.[side];
    fromBox(`eye_${side}`, 'eyewhite', eye?.box);
    // Iki cuts the lash from the same eyewhite and refuses a frame that differs from the eye's.
    if (layout[`eye_${side}`]) layout[`lash_${side}`] = { ...layout[`eye_${side}`] };
    const iris = eye?.iris;
    if (!iris) warn(`iris_${side}`, 'no landmark');
    else if (has(`iris_${side}`, 'iris')) {
      // The iris sits at the centre of mass of its eye white. The landmark iris centre is only the fallback when the part has no mass.
      const white = layout[`eye_${side}`];
      const size = parts.eyewhite;
      if (white && size?.mass) {
        // compose_layers_from_parts mirrors the eyewhite for eye_L: the part is drawn as the right eye.
        const mx = side === 'L' ? 1 - size.mass.x : size.mass.x;
        const cx = white.cx - white.w / 2 + mx * white.w;
        const cy = white.cy - ((white.w * size.height) / size.width) / 2 + size.mass.y * ((white.w * size.height) / size.width);
        put(`iris_${side}`, 'iris', cx, cy, 2 * iris.rx);
      } else put(`iris_${side}`, 'iris', iris.cx, iris.cy, 2 * iris.rx);
    }

    const brow = landmarks.brows?.[side];
    if (!brow?.line?.length) warn(`brow_${side}`, 'no landmark');
    else if (has(`brow_${side}`, 'brow')) {
      const [x0, x1] = extent(brow.line, 0);
      const [y0, y1] = extent(brow.line, 1);
      put(`brow_${side}`, 'brow', (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0);
    }
  }
  fromBox('nose', 'nose', landmarks.nose?.box);
  fromBox('mouth_inner', 'mouth_keyed', landmarks.mouth?.box);

  // Front hair: width from its landmark polygon. The top may not rise above the skull top, so the width shrinks (aspect kept) until it fits at the polygon centre.
  const hair = landmarks.frontHair;
  if (!hair?.length) warn('hair_front', 'no landmark');
  else if (has('hair_front', 'hair_front')) {
    const [x0, x1] = extent(hair, 0);
    const [y0, y1] = extent(hair, 1);
    const cy = (y0 + y1) / 2;
    const size = parts.hair_front as PartSize;
    let w = x1 - x0;
    if (skull?.length) {
      const maxH = 2 * (cy - skullTop);
      w = Math.min(w, Math.floor((maxH * size.width) / size.height));
    }
    put('hair_front', 'hair_front', (x0 + x1) / 2, cy, w);
  }

  // Body: width is head width over the ratio. Top at or above neckTopY.
  if (!skull?.length || landmarks.neckTopY === undefined) warn('body', 'no landmark');
  else if (has('body', 'body')) {
    const size = parts.body as PartSize;
    const w = Math.round(headWidth / HEAD_TO_BODY_RATIO);
    const h = Math.round((w * size.height) / size.width);
    const cx = (extent(skull, 0)[0] + extent(skull, 0)[1]) / 2;
    if (options.fullBody) put('body', 'body', cx, landmarks.neckTopY + h / 2, w);
    else {
      put('body', 'body', cx, Math.ceil(canvas.height - h / 2), w);
      if (canvas.height - h > landmarks.neckTopY) warn('body', `body is ${h} px tall: its top (y ${canvas.height - h}) is below neckTopY ${landmarks.neckTopY}`);
    }
  }
  return { layout, warnings };
}

/** Centre of mass of the pixels with alpha above 8 (the threshold of Iki's measure_layers), as a fraction of width and height. */
async function massCentre(file: string): Promise<{ x: number; y: number } | undefined> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++)
      if (data[(y * info.width + x) * info.channels + info.channels - 1] > 8) {
        sx += x + 0.5;
        sy += y + 0.5;
        n++;
      }
  return n ? { x: sx / n / info.width, y: sy / n / info.height } : undefined;
}

/** Pixel sizes of the part PNGs in a `parts detect` output folder, keyed by file name stem. */
export async function readPartSizes(dir: string): Promise<PartSizes> {
  const sizes: PartSizes = {};
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.png')) continue;
    const m = await sharp(path.join(dir, f)).metadata();
    if (!m.width || !m.height) continue;
    const stem = f.slice(0, -4);
    sizes[stem] = { width: m.width, height: m.height };
    if (stem === 'eyewhite') sizes[stem].mass = await massCentre(path.join(dir, f));
  }
  return sizes;
}

/** Reads the landmarks file, computes the layout, writes `{ layout, warnings }` to `outFile`. */
export async function placeDir(partsDir: string, landmarksFile: string, outFile: string, options: PlaceOptions = {}): Promise<PlaceResult> {
  const landmarks = JSON.parse(fs.readFileSync(landmarksFile, 'utf8')) as Landmarks;
  const result = computeLayout(await readPartSizes(partsDir), landmarks, options);
  fs.writeFileSync(outFile, JSON.stringify(result, null, 1) + '\n');
  return result;
}
