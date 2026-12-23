import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { edgeBandMask, measureRule, type CheckablePart, type Failure, type PartCheck, type PartImage } from './checks.js';
import { checkImages, loadDir } from './check-dir.js';
import { CROP_PAD, EDGE_BAND, cleanInterior, dropSpecks, scaled, trimAndPad, trimFlicks, type Canvas } from './mouth-fixes.js';
import { DEFAULT_RULES, type RuleCode, type Rules } from './rules.js';
import type { BBox } from './types.js';

export type FixName = 'trim-mouth-flicks' | 'clean-mouth-interior';

/** Rule code to fix, per label. A failure with no entry here has no fix. */
export const FIX_TABLE: Partial<Record<RuleCode, { label: CheckablePart['label']; fix: FixName }>> = {
  'mouth-corners': { label: 'mouth_keyed', fix: 'trim-mouth-flicks' },
  'interior-no-outline': { label: 'mouth_interior', fix: 'clean-mouth-interior' },
};

/** mouth_keyed: opaque pieces under this many px left after trimming flicks are dropped. Same as `parts detect`. */
export const FLICK_SPECK_PX = 15;

/**
 * Trims the corner flicks of mouth_keyed and drops the cut-off specks, unless that opens the outline: the trim cuts
 * fixed strips at both ends, and on a mouth with round corners and no flicks (sheet 2) those strips are the outline.
 * Then `p` is left unchanged and the result is false.
 */
export function trimFlicksKeepingOutline(p: Canvas, scale: number, rules: Rules = DEFAULT_RULES): boolean {
  const leaked = (c: Canvas) => measureRule({ id: 'mouth_keyed', label: 'mouth_keyed', rgba: c.rgba, width: c.w, height: c.h }, 'outline-closed', rules);
  const before = leaked(p);
  const trial: Canvas = { ...p, rgba: Uint8Array.from(p.rgba) };
  trimFlicks(trial, scale);
  dropSpecks(trial, Math.max(1, Math.round(FLICK_SPECK_PX * scale * scale)));
  if (leaked(trial) > before) return false;
  p.rgba.set(trial.rgba);
  return true;
}

export interface FixEntry {
  id: string;
  fix: FixName;
  rule: RuleCode;
  before: number;
  after: number;
}

export interface FixedPart {
  image: PartImage;
  /** Offset of the new crop origin from the old one, in px. */
  dx: number;
  dy: number;
  fixes: FixEntry[];
}

/**
 * Applies the fix for each failure of `part` that has one in FIX_TABLE. Without such a failure the part is returned unchanged.
 * `scale` is the sheet scale of `parts detect` (1 for a 1024x1024 sheet).
 */
export function fixPart(part: CheckablePart, failures: Failure[], rules: Rules = DEFAULT_RULES, scale = 1): FixedPart {
  let image: PartImage = part;
  let dx = 0, dy = 0;
  const fixes: FixEntry[] = [];
  for (const f of failures) {
    const entry = FIX_TABLE[f.rule];
    if (!entry || entry.label !== part.label) continue;
    let canvas: Canvas = { rgba: new Uint8Array(image.rgba), w: image.width, h: image.height, x0: dx, y0: dy };
    if (entry.fix === 'trim-mouth-flicks') {
      if (!trimFlicksKeepingOutline(canvas, scale, rules)) continue;
    } else {
      canvas = cleanInterior(canvas, scale);
    }
    const t = trimAndPad(canvas, scaled(CROP_PAD, scale));
    if (!t) continue;
    image = { rgba: t.rgba, width: t.width, height: t.height };
    dx = t.x; dy = t.y;
    fixes.push({ id: part.id, fix: entry.fix, rule: f.rule, before: f.measured, after: measureRule({ ...part, ...image }, f.rule, rules) });
  }
  return { image, dx, dy, fixes };
}

/**
 * Removes magenta from pixels within `band` px of the part edge: where min(R, B) > G, R and B drop by min(R, B) - G.
 * Pixels further in are never touched. mouth_interior is returned unchanged, because despill turns the pink tongue orange.
 * Returns the number of changed pixels.
 */
export function despill(part: CheckablePart, band = EDGE_BAND, rules: Rules = DEFAULT_RULES): number {
  if (part.label === 'mouth_interior') return 0;
  const edge = edgeBandMask(part, band, rules);
  const { rgba } = part;
  let changed = 0;
  for (let i = 0; i < part.width * part.height; i++) {
    if (!edge[i]) continue;
    const s = Math.min(rgba[i * 4], rgba[i * 4 + 2]) - rgba[i * 4 + 1];
    if (s <= 0) continue;
    rgba[i * 4] -= s;
    rgba[i * 4 + 2] -= s;
    changed++;
  }
  return changed;
}

export interface FixDirResult {
  checks: PartCheck[];
  fixes: FixEntry[];
  /** Pixels changed by despill, per part id. Parts with 0 are left out. */
  despilled: Record<string, number>;
}

/**
 * Fixes the output folder of `parts detect` in place. Runs the checks, applies the table fixes to failing parts,
 * despills every part, runs the checks again and writes checks.json and fixes.json.
 * A part that still fails is marked needsRegeneration. Rewrites parts.json when a fix moved a crop.
 */
export async function fixDir(dir: string, rules: Rules = DEFAULT_RULES, scale = 1): Promise<FixDirResult> {
  const { parts, images } = await loadDir(dir);
  const before = checkImages(parts, images, rules);
  const fixes: FixEntry[] = [];
  const despilled: Record<string, number> = {};
  const changed = new Set<string>();
  for (const [i, p] of parts.entries()) {
    const img = images.get(p.id)!;
    const fixed = fixPart({ id: p.id, label: p.label, ...img }, before[i].failures, rules, scale);
    if (fixed.fixes.length) {
      images.set(p.id, fixed.image);
      const b: BBox = { x: p.bbox.x + fixed.dx, y: p.bbox.y + fixed.dy, width: fixed.image.width, height: fixed.image.height };
      p.bbox = b;
      fixes.push(...fixed.fixes);
      changed.add(p.id);
    }
    const n = despill({ id: p.id, label: p.label, ...images.get(p.id)! }, scaled(EDGE_BAND, scale), rules);
    if (n) { despilled[p.id] = n; changed.add(p.id); }
  }
  for (const id of changed) {
    const img = images.get(id)!;
    await sharp(img.rgba, { raw: { width: img.width, height: img.height, channels: 4 } }).png().toFile(path.join(dir, `${id}.png`));
  }
  if (fixes.length) fs.writeFileSync(path.join(dir, 'parts.json'), JSON.stringify(parts, null, 2) + '\n');
  const checks = checkImages(parts, images, rules).map((c) => ({ ...c, needsRegeneration: !c.passed }));
  fs.writeFileSync(path.join(dir, 'checks.json'), JSON.stringify(checks, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'fixes.json'), JSON.stringify(fixes, null, 2) + '\n');
  return { checks, fixes, despilled };
}
