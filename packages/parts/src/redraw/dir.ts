// Stage 2, step 5 (specs/M1-redraw.md): redraw the parts that `parts fix` left with needsRegeneration.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { checkPart, type CheckablePart, type Failure, type PartImage } from '../checks.js';
import { checkImages, loadDir } from '../check-dir.js';
import { detectPartsWithCrops } from '../detect.js';
import { despill, fixPart } from '../fix.js';
import { EDGE_BAND } from '../mouth-fixes.js';
import { buildPrompt } from './prompts.js';
import type { Redraw } from './redraw.js';
import { plainText } from './rules-text.js';

/** Calls per part. Chosen by the repository owner: 2. */
export const DEFAULT_ATTEMPTS = 2;
/** Calls per run. Chosen by the repository owner: 6, about US$0.24 at US$0.04 per image (docs/decisions.md). */
export const DEFAULT_MAX_CALLS = 6;

export interface RedrawOptions {
  redraw: Redraw;
  /** Picture that shows the style to match. Chosen by the repository owner: the whole sheet. */
  reference: string;
  attempts?: number;
  maxCalls?: number;
}

export interface RedrawEntry {
  id: string;
  attempt: number;
  prompt: string;
  /** Failed rule codes the prompt was built from. */
  rules: string[];
  result: 'kept' | 'failed' | 'no-crop' | 'error';
  /** Failures of the redrawn crop after its pixel fixes. */
  after: Failure[];
  message?: string;
}

export interface RedrawResult {
  calls: number;
  entries: RedrawEntry[];
  /** Parts that needed a redraw and got no call because the run reached maxCalls. */
  notTried: string[];
  /** Parts that still need a redraw after the run. */
  stillFailing: string[];
}

interface StoredCheck { id: string; label: string; failures: Failure[]; needsRegeneration?: boolean }

const encode = (img: PartImage) => sharp(Buffer.from(img.rgba), { raw: { width: img.width, height: img.height, channels: 4 } }).png().toBuffer();

/** Cuts the drawing like `parts detect`, runs the pixel fixes and despill like `parts fix`, then checks it. */
async function cutAndCheck(drawn: Buffer, id: string, label: string): Promise<{ image: PartImage; failures: Failure[] } | undefined> {
  const { parts, crops } = await detectPartsWithCrops(drawn);
  const best = parts.filter((p) => p.label === label).sort((a, b) => b.confidence - a.confidence)[0];
  const crop = best && crops.find((c) => c.id === best.id);
  if (!crop) return undefined;
  const part: CheckablePart = { id, label: label as CheckablePart['label'], rgba: crop.rgba, width: crop.width, height: crop.height };
  const fixed = fixPart(part, checkPart(part).failures);
  const image = fixed.image;
  despill({ ...part, ...image }, EDGE_BAND);
  return { image, failures: checkPart({ ...part, ...image }).failures };
}

/**
 * Redraws, in parts.json order, each part that checks.json marks needsRegeneration. A drawing that passes every part
 * rule replaces `<part>.png` (the first replacement keeps the old one as `<part>.orig.png`). After a call, checks.json
 * is rewritten and redraws.json lists every call. With no part to redraw, no file changes.
 */
export async function redrawDir(dir: string, options: RedrawOptions): Promise<RedrawResult> {
  const attempts = options.attempts ?? DEFAULT_ATTEMPTS;
  const maxCalls = options.maxCalls ?? DEFAULT_MAX_CALLS;
  const order: { id: string; label: string }[] = JSON.parse(fs.readFileSync(path.join(dir, 'parts.json'), 'utf8'));
  const stored: StoredCheck[] = JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8'));
  const todo = order.map((p) => stored.find((c) => c.id === p.id)).filter((c): c is StoredCheck => !!c?.needsRegeneration);
  const key = process.env.GEMINI_API_KEY;
  const scrub = (s: string) => (key ? s.split(key).join('[key]') : s);

  const entries: RedrawEntry[] = [];
  const notTried: string[] = [];
  let calls = 0;
  for (const part of todo) {
    if (calls >= maxCalls) { notTried.push(part.id); continue; }
    const rules = part.failures.map((f) => f.rule);
    let last: RedrawEntry | undefined;
    for (let attempt = 1; attempt <= attempts && calls < maxCalls; attempt++) {
      let prompt = buildPrompt(part.label, rules);
      if (last?.result === 'failed' && last.after.length) prompt += `\nThe last drawing failed: ${plainText(last.after[0].rule).replace(/\.$/, '')}.`;
      if (last?.result === 'no-crop') prompt += `\nThe last drawing had no ${part.label.replace(/_/g, ' ')} in it.`;
      calls++;
      const entry: RedrawEntry = { id: part.id, attempt, prompt, rules, result: 'error', after: [] };
      entries.push(entry);
      last = entry;
      let drawn: Buffer;
      try {
        drawn = await options.redraw.redraw(part.id, prompt, options.reference);
      } catch (e) {
        entry.message = scrub((e as Error).message);
        continue;
      }
      let cut;
      try { cut = await cutAndCheck(drawn, part.id, part.label); } catch (e) { entry.message = scrub(`not an image: ${(e as Error).message}`); continue; }
      if (!cut) { entry.result = 'no-crop'; continue; }
      entry.after = cut.failures;
      if (cut.failures.length) { entry.result = 'failed'; continue; }
      const file = path.join(dir, `${part.id}.png`);
      const orig = path.join(dir, `${part.id}.orig.png`);
      if (!fs.existsSync(orig)) fs.copyFileSync(file, orig);
      fs.writeFileSync(file, await encode(cut.image));
      entry.result = 'kept';
      break;
    }
  }

  let stillFailing = todo.map((c) => c.id);
  if (calls > 0) {
    const { parts, images } = await loadDir(dir);
    const checks = checkImages(parts, images).map((c) => ({ ...c, needsRegeneration: !c.passed }));
    fs.writeFileSync(path.join(dir, 'checks.json'), JSON.stringify(checks, null, 2) + '\n');
    fs.writeFileSync(path.join(dir, 'redraws.json'), JSON.stringify(entries, null, 2) + '\n');
    stillFailing = checks.filter((c) => c.needsRegeneration).map((c) => c.id);
  }
  return { calls, entries, notTried, stillFailing };
}
