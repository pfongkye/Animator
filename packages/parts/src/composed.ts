import fs from 'node:fs';
import path from 'node:path';
import { loadPng } from './check-dir.js';
import { LIP_TICK_MIN_RISE, LIP_TICK_OFFSET, LIP_TICKS_MAX_PERCENT, LIP_TICK_SEARCH } from './rules.js';
import { CHIN_V_EDGE_ROWS, CHIN_V_MAX_PIXELS } from './rules.js';
import { countOrange } from './chin-fix.js';
import type { PartImage } from './checks.js';

/** Composition-level check, run on the output folder of Iki `compose_layers_from_parts` (layers/*.png and preview.png). */
export interface ComposedCheck {
  rule: 'lip-ticks';
  passed: boolean;
  /** Spike columns of the drawn lip line in percent of its columns. */
  measured: number;
  limit: number;
  /** Canvas x of each spike column. */
  columns: number[];
  message: string;
}

const dark = (img: PartImage, i: number, luminance: number) =>
  img.rgba[i + 3] >= 128 && 0.299 * img.rgba[i] + 0.587 * img.rgba[i + 1] + 0.114 * img.rgba[i + 2] < luminance;

/**
 * Finds the thin vertical ticks that Iki's closed-mouth redraw puts above the lip line in preview.png.
 * The lip_upper layer file has none of them, so the check reads the preview, not the part.
 * Per column inside the lip_upper box, top(x) is the first dark row. A column is a tick when top(x) lies
 * LIP_TICK_MIN_RISE px or more above both top(x - LIP_TICK_OFFSET) and top(x + LIP_TICK_OFFSET).
 * The sloped line is monotone over that span, so only a spike passes.
 * Columns where the nose layer is opaque inside the scan rows are skipped: the nose line drawn under the nose is art, not a tick.
 */
export function measureLipTicks(lipUpper: PartImage, preview: PartImage, nose?: PartImage, luminance = 90): { percent: number; columns: number[] } {
  const { width: W, height: H } = lipUpper;
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (lipUpper.rgba[(y * W + x) * 4 + 3] >= 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  if (x1 < 0) throw new Error('lip_upper has no opaque pixel, the composition is broken');
  if (preview.width !== W || preview.height !== H) throw new Error(`preview is ${preview.width}x${preview.height}, lip_upper is ${W}x${H}`);
  const from = Math.max(0, y0 - LIP_TICK_SEARCH), to = Math.min(H - 1, y1 + LIP_TICK_SEARCH);
  const underNose = (x: number): boolean => {
    if (!nose || nose.width !== W || nose.height !== H) return false;
    for (let y = from; y <= to; y++) if (nose.rgba[(y * W + x) * 4 + 3] >= 128) return true;
    return false;
  };
  const top = (x: number): number => {
    for (let y = from; y <= to; y++) if (dark(preview, (y * W + x) * 4, luminance)) return y;
    return Infinity;
  };
  const tops = new Map<number, number>();
  for (let x = x0 - LIP_TICK_OFFSET; x <= x1 + LIP_TICK_OFFSET; x++) if (x >= 0 && x < W) tops.set(x, top(x));
  const columns: number[] = [];
  let line = 0;
  for (let x = x0; x <= x1; x++) {
    const t = tops.get(x)!, l = tops.get(x - LIP_TICK_OFFSET) ?? Infinity, r = tops.get(x + LIP_TICK_OFFSET) ?? Infinity;
    if (t === Infinity) continue;
    line++;
    if (underNose(x)) continue;
    if (l - t >= LIP_TICK_MIN_RISE && r - t >= LIP_TICK_MIN_RISE && l !== Infinity && r !== Infinity) columns.push(x);
  }
  return { percent: line === 0 ? 0 : Math.round((columns.length / line) * 1000) / 10, columns };
}

/** Reads lip_upper.png and preview.png from a layers folder and applies the lip-ticks limit. Throws on an empty lip_upper or a preview of another size. */
export async function checkComposedDir(layersDir: string, limit = LIP_TICKS_MAX_PERCENT): Promise<ComposedCheck> {
  const [lipUpper, preview] = await Promise.all([loadPng(path.join(layersDir, 'lip_upper.png')), loadPng(path.join(layersDir, 'preview.png'))]);
  const nosePath = path.join(layersDir, 'nose.png');
  const { percent, columns } = measureLipTicks(lipUpper, preview, fs.existsSync(nosePath) ? await loadPng(nosePath) : undefined);
  const passed = percent <= limit;
  return {
    rule: 'lip-ticks', passed, measured: percent, limit, columns,
    message: `preview: lip-ticks: ${percent} % of lip line columns measured, limit ${limit}`,
  };
}

export interface ChinVCheck {
  rule: 'chin-v';
  passed: boolean;
  /** Orange face pixels CHIN_V_EDGE_ROWS below the lip_upper box and down to the bottom of lip_lower, inside the lip_upper columns. */
  measured: number;
  limit: number;
  message: string;
}

/** Reads face.png, lip_upper.png and lip_lower.png from a layers folder and counts (undefined when one is missing, as in layer sets without a lower lip) the orange pixels under the upper lip line. */
export async function checkChinVDir(layersDir: string, limit = CHIN_V_MAX_PIXELS): Promise<ChinVCheck | undefined> {
  if (!['face', 'lip_upper', 'lip_lower'].every((n) => fs.existsSync(path.join(layersDir, `${n}.png`)))) return undefined;
  const [face, up, low] = await Promise.all(['face', 'lip_upper', 'lip_lower'].map((n) => loadPng(path.join(layersDir, `${n}.png`))));
  const box = (img: PartImage) => {
    let x0 = img.width, x1 = -1, y0 = img.height, y1 = -1;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++)
      if (img.rgba[(y * img.width + x) * 4 + 3] >= 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < 0) throw new Error('lip layer has no opaque pixel, the composition is broken');
    return { x0, x1, y0, y1 };
  };
  const u = box(up), l = box(low);
  const measured = countOrange(face, u.x0, u.y1 + 1 + CHIN_V_EDGE_ROWS, u.x1, l.y1);
  return { rule: 'chin-v', passed: measured <= limit, measured, limit, message: `face: chin-v: ${measured} orange px under the upper lip line, limit ${limit}` };
}
