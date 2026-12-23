// AI-guided mode on the server: one proposal per failure of a part, the "after" image of a proposal, and the stored result an Accept writes.
// Nothing here writes to the parts folder. Accept (server/app.ts) does, through the same save path as the editor.
import crypto from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';
import { detectPartsWithCrops } from '../../parts/src/detect.js';
import { loadPng } from '../../parts/src/check-dir.js';
import { checkPart, measureRule, type CheckablePart, type PartCheck, type PartImage } from '../../parts/src/checks.js';
import { FIX_TABLE, fixPart, type FixName } from '../../parts/src/fix.js';
import type { RuleCode } from '../../parts/src/rules.js';
import { buildPrompt } from '../../parts/src/redraw/prompts.js';
import type { Redraw } from '../../parts/src/redraw/redraw.js';
import { RULE_TEXT, plainText, whatYouWillSee } from '../../parts/src/redraw/rules-text.js';
import type { PartInfo } from './folder.js';

/** Range of the editable `scale` of a pixel fix. Chosen: 1 to 4. 1 is the default of `parts fix`. */
export const FIX_SCALE_MIN = 1;
export const FIX_SCALE_MAX = 4;

/** Previews kept for Accept. The oldest is dropped past this. Chosen: 20. */
export const MAX_STORED = 20;

export type ProposalKind = 'pixel-fix' | 'redraw' | 'none';

export interface Proposal {
  rule: string;
  plain: string;
  whatYouWillSee: string;
  message: string;
  measured: number;
  limit: number;
  kind: ProposalKind;
  /** pixel-fix: the fix of the `parts fix` table and its editable parameter. */
  fix?: { name: FixName; params: { scale: number } };
  /** redraw: the prompt text. The novice may edit it. */
  prompt?: string;
  /** none: why no proposal exists. */
  note?: string;
}

export function proposalsFor(part: PartInfo): Proposal[] {
  const rules = part.failures.map((f) => f.rule as string);
  return part.failures.map((f) => {
    const base = { rule: f.rule, plain: plainText(f.rule), whatYouWillSee: whatYouWillSee(f.rule, part.label), message: f.message, measured: f.measured, limit: f.limit };
    const entry = FIX_TABLE[f.rule as RuleCode];
    if (entry && entry.label === part.label) return { ...base, kind: 'pixel-fix' as const, fix: { name: entry.fix, params: { scale: FIX_SCALE_MIN } } };
    if (RULE_TEXT[f.rule]?.redraw) return { ...base, kind: 'redraw' as const, prompt: buildPrompt(part.label, rules) };
    return { ...base, kind: 'none' as const, note: 'This needs a new drawing or an edit by hand. Use the edit tools.' };
  });
}

export interface PreviewResult {
  id: string;
  kind: 'pixel-fix' | 'redraw';
  /** PNG that Accept writes, base64. */
  after: string;
  width: number;
  height: number;
  /** Checks of the new image as the part (all rules of its label). */
  check: PartCheck;
  /** Measured value of the rule of the proposal on the new image. */
  measuredAfter: number;
  /** True when every rule of the part passes on the new image. */
  passed: boolean;
}

export interface StoredPreview { part: string; png: Buffer; image: PartImage }

export class ProposalError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

interface Computed { png: Buffer; image: PartImage; check: PartCheck; measuredAfter: number }

const encode = (image: PartImage): Promise<Buffer> => sharp(image.rgba, { raw: { width: image.width, height: image.height, channels: 4 } }).png().toBuffer();

/** Pixel fix on the part as it is on disk, in memory. The part files stay as they are. */
export async function previewFix(dir: string, part: PartInfo, rule: string, params: { scale?: unknown }): Promise<Computed> {
  const entry = FIX_TABLE[rule as RuleCode];
  const failure = part.failures.find((f) => f.rule === rule);
  if (!entry || entry.label !== part.label || !failure) throw new ProposalError(400, `no pixel fix for ${rule} on ${part.id}`);
  const scale = params.scale === undefined ? FIX_SCALE_MIN : Number(params.scale);
  if (!Number.isFinite(scale) || scale < FIX_SCALE_MIN || scale > FIX_SCALE_MAX) throw new ProposalError(400, `scale must be a number from ${FIX_SCALE_MIN} to ${FIX_SCALE_MAX}`);
  const img = await loadPng(path.join(dir, `${part.id}.png`));
  const fixed = fixPart({ id: part.id, label: part.label, ...img }, [failure], undefined, scale);
  if (!fixed.fixes.length) throw new ProposalError(422, 'the fix changed nothing');
  const check = checkPart({ id: part.id, label: part.label, ...fixed.image });
  return { png: await encode(fixed.image), image: fixed.image, check, measuredAfter: fixed.fixes[0].after };
}

/** Calls Redraw, cuts the new drawing from its background like `parts detect` and checks it. */
export async function previewRedraw(redraw: Redraw, part: PartInfo, rule: string, prompt: string, referencePath: string): Promise<Computed> {
  let drawn: Buffer;
  try { drawn = await redraw.redraw(part.id, prompt, referencePath); } catch (e) { throw new ProposalError(502, (e as Error).message); }
  let result;
  try { result = await detectPartsWithCrops(drawn); } catch { throw new ProposalError(502, 'the redraw did not return an image'); }
  const sizes = new Map(result.parts.map((p) => [p.id, p.bbox.width * p.bbox.height]));
  const best = [...result.crops].sort((a, b) => (sizes.get(b.id) ?? 0) - (sizes.get(a.id) ?? 0))[0];
  if (!best) throw new ProposalError(422, 'no drawing found in the redraw, the picture is empty');
  const image: PartImage = { rgba: best.rgba, width: best.width, height: best.height };
  const checkable: CheckablePart = { id: part.id, label: part.label as CheckablePart['label'], ...image };
  const check = checkPart(checkable);
  return { png: await encode(image), image, check, measuredAfter: measureRule(checkable, rule as RuleCode) };
}

/** Stores the result for Accept and builds the answer of the preview route. */
export function finish(kind: PreviewResult['kind'], r: Computed, store: Map<string, StoredPreview>, part: string): PreviewResult {
  const id = crypto.randomUUID();
  if (store.size >= MAX_STORED) store.delete(store.keys().next().value!);
  store.set(id, { part, png: r.png, image: r.image });
  return { id, kind, after: r.png.toString('base64'), width: r.image.width, height: r.image.height, check: r.check, measuredAfter: r.measuredAfter, passed: r.check.passed };
}
