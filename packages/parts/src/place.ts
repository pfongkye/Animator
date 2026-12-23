import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

/** Head width over shoulder width. Chosen by the repository owner (specs/M1-placement.md, "Head and body ratio"). */
export const HEAD_TO_BODY_RATIO = 0.7;
/**
 * Mouth width over landmark mouth box width. Chosen: 0.85. The `lip-ticks` check of `parts check-composed` (limit 1 %)
 * passes on fox-parts-v3 up to mouth_inner w 218 (w 219 measures 1.4 %). 0.85 * 256 = 217.6, placed w 218 (34.3 % of head width).
 */
export const MOUTH_WIDTH_SCALE = 0.85;
/**
 * hair_front width over head width. Chosen: 0.2 (127 px at head width 636). Round 5 hand layout: w 130. The skull-top rule of round 6 gave w 88 (13.8 %).
 */
export const HAIR_FRONT_HEAD_RATIO = 0.2;
/**
 * Rows the tuft base goes below the first opaque row of the face plate in the centre column, in canvas px. Chosen: 4.
 * The tuft is drawn over the face, so the overlap hides the join. Measured at the round 6 layout: the face crown is at y 367, the tuft base at y 359 (gap 8 px at the centre).
 */
export const HAIR_FRONT_OVERLAP = 4;
/** Iki canvas, in px. */
export const CANVAS = { width: 1100, height: 1100 } as const;
/**
 * Rows the body top sits above the placed chin. From the fox reference: skull bottom y 785, neckTopY 755.
 * A face part taller than the reference skull ends lower, and a body top at neckTopY would then hide the neck behind it.
 */
export const NECK_OVERLAP = 30;
/** Rows a body top wider than the chin sits above the face bottom at the edges of that top. Chosen: 4, past the face outline's anti-aliased rows. */
export const NECK_SIDE_OVERLAP = 4;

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
  /** mouth_keyed only: the row, as a fraction of height, at the middle of the lip line in the centre column (first opaque row to first green row). */
  lineY?: number;
  /** face only: first opaque row (alpha above 8) in the centre column, as a fraction of height. This is the crown of the head plate between the ears. */
  crownY?: number;
  /** hair_front only: row after the last opaque row (alpha above 8) in the centre column, as a fraction of height. This is where the tuft meets the head. */
  baseY?: number;
  /** face only: per column, the row after the last pixel with alpha 128 or more, as a fraction of height; -1 for an empty column. */
  bottomRows?: number[];
  /** body only: first and last-plus-one column of the first row with alpha 128 or more, as fractions of width. */
  topSpan?: [number, number];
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
  /** Put nose and mouth at their landmark box centres, full landmark width, and keep the skull-top rule for hair_front (the round 4 and 5 layouts). Default false. */
  boxCentred?: boolean;
  /** Also write a `hair_back` entry on the frame of `hair_front`, for the tuft drawn behind the face (`parts fix-tuft` writes hair_back.png). Default false. */
  hairBack?: boolean;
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
  if (options.boxCentred) {
    fromBox('nose', 'nose', landmarks.nose?.box);
    fromBox('mouth_inner', 'mouth_keyed', landmarks.mouth?.box);
  } else {
    // Mouth: part top at the landmark box top, width MOUTH_WIDTH_SCALE of the box width. The upper lip line then sits at the landmark corners.
    const mbox = landmarks.mouth?.box;
    let lineEnd: number | undefined;
    if (!mbox) warn('mouth_inner', 'no landmark');
    else if (has('mouth_inner', 'mouth_keyed')) {
      const size = parts.mouth_keyed as PartSize;
      const w = (mbox[2] - mbox[0]) * MOUTH_WIDTH_SCALE;
      const h = (w * size.height) / size.width;
      put('mouth_inner', 'mouth_keyed', (mbox[0] + mbox[2]) / 2, mbox[1] + h / 2, w);
      if (size.lineY !== undefined) lineEnd = mbox[1] + size.lineY * h;
      else warn('nose', 'mouth_keyed.png has no lip line in its centre column: nose is centred on its box');
    }
    // Nose: width of the landmark box. The bottom of the part (the end of its vertical line) is on the mouth lip line.
    const nbox = landmarks.nose?.box;
    if (!nbox) warn('nose', 'no landmark');
    else if (has('nose', 'nose')) {
      const size = parts.nose as PartSize;
      const w = nbox[2] - nbox[0];
      const h = (w * size.height) / size.width;
      put('nose', 'nose', (nbox[0] + nbox[2]) / 2, lineEnd === undefined ? (nbox[1] + nbox[3]) / 2 : lineEnd - h / 2, w);
    }
  }

  // Front hair: the tuft base rests on the head plate. The skull landmark is a hand polygon whose top (y 296) is 71 px above the plate crown (y 367), so the skull top is not used.
  const hair = landmarks.frontHair;
  if (!hair?.length) warn('hair_front', 'no landmark');
  else if (has('hair_front', 'hair_front')) {
    const [x0, x1] = extent(hair, 0);
    const [y0, y1] = extent(hair, 1);
    const size = parts.hair_front as PartSize;
    const face = layout.face;
    const faceSize = parts.face;
    if (!options.boxCentred && face && faceSize?.crownY !== undefined && size.baseY !== undefined) {
      const w = headWidth * HAIR_FRONT_HEAD_RATIO;
      const h = (w * size.height) / size.width;
      const crown = face.cy - ((face.w * faceSize.height) / faceSize.width) / 2 + faceSize.crownY * ((face.w * faceSize.height) / faceSize.width);
      put('hair_front', 'hair_front', (x0 + x1) / 2, crown + HAIR_FRONT_OVERLAP - size.baseY * h + h / 2, w);
    } else {
      // No row measures: the top may not rise above the skull top, so the width shrinks (aspect kept) until it fits at the polygon centre.
      const cy = (y0 + y1) / 2;
      let w = x1 - x0;
      if (skull?.length) {
        const maxH = 2 * (cy - skullTop);
        w = Math.min(w, Math.floor((maxH * size.width) / size.height));
      }
      put('hair_front', 'hair_front', (x0 + x1) / 2, cy, w);
    }
  }

  // The tuft is drawn behind the face as hair_back (made from hair_front.png by `parts fix-tuft`), on the same frame as hair_front.
  if (options.hairBack && layout.hair_front) layout.hair_back = { ...layout.hair_front, src: 'hair_back.png' };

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
      const top = neckTop(layout, parts, landmarks)!;
      // h is rounded, so a body cut to start exactly at the neck line can land up to a pixel under it.
      if (canvas.height - h > Math.round(top) + 1) warn('body', `body is ${h} px tall: its top (y ${canvas.height - h}) is below the neck line y ${Math.round(top)}`);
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

/** Middle of the lip line in the centre column: first opaque row to the first green row (g above 200 and 100 above r and b), as a fraction of height. */
async function lipLine(file: string): Promise<number | undefined> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const x = Math.floor(info.width / 2);
  let first = -1;
  for (let y = 0; y < info.height; y++) {
    const i = (y * info.width + x) * info.channels;
    if (data[i + info.channels - 1] <= 8) continue;
    if (first < 0) first = y;
    if (data[i + 1] > 200 && data[i + 1] - data[i] > 100 && data[i + 1] - data[i + 2] > 100) return y > first ? ((first + y) / 2) / info.height : undefined;
  }
  return undefined;
}

/** First opaque row (alpha above 8) in the centre column, and the row after the last one, as fractions of height. */
async function centreColumnSpan(file: string): Promise<{ first: number; end: number } | undefined> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const x = Math.floor(info.width / 2);
  let first = -1;
  let last = -1;
  for (let y = 0; y < info.height; y++)
    if (data[(y * info.width + x) * info.channels + info.channels - 1] > 8) {
      if (first < 0) first = y;
      last = y;
    }
  return first < 0 ? undefined : { first: first / info.height, end: (last + 1) / info.height };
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
    if (stem === 'face' || stem === 'hair_front') {
      const span = await centreColumnSpan(path.join(dir, f));
      if (span && stem === 'face') sizes[stem].crownY = span.first;
      if (span && stem === 'hair_front') sizes[stem].baseY = span.end;
    }
    if (stem === 'mouth_keyed') sizes[stem].lineY = await lipLine(path.join(dir, f));
    if (stem === 'face' || stem === 'body') {
      const size = sizes[stem];
      const { data, info } = await sharp(path.join(dir, f)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const { width: W, height: H, channels: C } = info;
      const opaque = (x: number, y: number) => data[(y * W + x) * C + C - 1] >= 128;
      if (stem === 'face') {
        size.bottomRows = Array.from({ length: W }, (_, x) => {
          for (let y = H - 1; y >= 0; y--) if (opaque(x, y)) return (y + 1) / H;
          return -1;
        });
      } else {
        for (let y = 0; y < H && !size.topSpan; y++) {
          let a = -1, b = -1;
          for (let x = 0; x < W; x++) if (opaque(x, y)) { if (a < 0) a = x; b = x; }
          if (a >= 0) size.topSpan = [a / W, (b + 1) / W];
        }
      }
    }
  }
  return sizes;
}

/** Where the body top goes: NECK_OVERLAP above the bottom of the placed face, but never above neckTopY. */
export function neckTop(layout: Record<string, LayoutEntry>, parts: PartSizes, landmarks: Landmarks): number | undefined {
  if (landmarks.neckTopY === undefined) return undefined;
  const face = layout.face, size = parts.face;
  if (!face || !size) return landmarks.neckTopY;
  const faceH = (face.w * size.height) / size.width;
  const chin = face.cy + faceH / 2;
  let top = chin - NECK_OVERLAP;
  // A flat body top wider than the chin shows beside it unless it starts above the face bottom over its whole span.
  const body = layout.body, span = parts.body?.topSpan, rows = size.bottomRows;
  if (body && span && rows) {
    const faceX0 = face.cx - face.w / 2, faceTop = face.cy - faceH / 2;
    const bodyX0 = body.cx - body.w / 2;
    let highest = Infinity;
    for (let X = Math.ceil(bodyX0 + span[0] * body.w); X < bodyX0 + span[1] * body.w; X++) {
      const fx = Math.floor(((X - faceX0) * size.width) / face.w);
      const end = fx >= 0 && fx < rows.length ? rows[fx] : -1;
      if (end > 0) highest = Math.min(highest, faceTop + end * faceH);
    }
    if (highest < Infinity) top = Math.min(top, highest - NECK_SIDE_OVERLAP);
  }
  return Math.max(landmarks.neckTopY, top);
}

/** Reads the landmarks file, computes the layout, writes `{ layout, warnings }` to `outFile`. */
export async function placeDir(partsDir: string, landmarksFile: string, outFile: string, options: PlaceOptions = {}): Promise<PlaceResult> {
  const landmarks = JSON.parse(fs.readFileSync(landmarksFile, 'utf8')) as Landmarks;
  const result = computeLayout(await readPartSizes(partsDir), landmarks, options);
  fs.writeFileSync(outFile, JSON.stringify(result, null, 1) + '\n');
  return result;
}
