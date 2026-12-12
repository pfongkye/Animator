import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { checkPart, type PartCheck, type PartImage } from './checks.js';
import { DEFAULT_RULES, type Rules } from './rules.js';
import type { DetectedPart } from './types.js';

export async function loadPng(file: string): Promise<PartImage> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { rgba: new Uint8Array(data), width: info.width, height: info.height };
}

/** Reads parts.json and one PNG per part from the output folder of `parts detect`. */
export async function loadDir(dir: string): Promise<{ parts: DetectedPart[]; images: Map<string, PartImage> }> {
  const parts: DetectedPart[] = JSON.parse(fs.readFileSync(path.join(dir, 'parts.json'), 'utf8'));
  const images = new Map<string, PartImage>();
  for (const p of parts) images.set(p.id, await loadPng(path.join(dir, `${p.id}.png`)));
  return { parts, images };
}

/** Checks every part. The k-th iris is paired with the k-th eyewhite in the order of parts. */
export function checkImages(parts: DetectedPart[], images: Map<string, PartImage>, rules: Rules = DEFAULT_RULES): PartCheck[] {
  const eyes = parts.filter((p) => p.label === 'eyewhite');
  let irisIndex = 0;
  return parts.map((p) => {
    const eye = p.label === 'iris' ? eyes[irisIndex++] : undefined;
    return checkPart({ id: p.id, label: p.label, ...images.get(p.id)!, eyewhite: eye && images.get(eye.id) }, rules);
  });
}

/**
 * Checks every part in the output folder of `parts detect` (parts.json and one PNG per part).
 * The k-th iris is paired with the k-th eyewhite in the order of parts.json.
 * Writes checks.json to the same folder and returns its entries.
 */
export async function checkDir(dir: string, rules: Rules = DEFAULT_RULES): Promise<PartCheck[]> {
  const { parts, images } = await loadDir(dir);
  const checks = checkImages(parts, images, rules);
  fs.writeFileSync(path.join(dir, 'checks.json'), JSON.stringify(checks, null, 2) + '\n');
  return checks;
}
