import fs from 'node:fs';
import path from 'node:path';
import { resolveLabel, type Label } from '../../parts/src/index.js';
import { checkImages, loadPng } from '../../parts/src/check-dir.js';
import type { PartCheck, PartImage } from '../../parts/src/index.js';
import type { BBox, DetectedPart } from '../../parts/src/types.js';

export interface PartInfo {
  id: string;
  label: Label;
  width: number;
  height: number;
  bbox?: BBox;
  confidence?: number;
  passed: boolean;
  failures: PartCheck['failures'];
}

const ID = /^[A-Za-z0-9_-]+$/;
export const isPartId = (id: string) => ID.test(id);

/** Every `*.png` in the folder except `*.orig.png`, sorted by name. */
export function listPartIds(dir: string): string[] {
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.png') && !f.endsWith('.orig.png'))
    .map((f) => f.slice(0, -4))
    .filter(isPartId)
    .sort();
}

function readJson<T>(file: string): T | undefined {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return undefined; }
}

interface Loaded { listed: DetectedPart[] | undefined; partIds: string[]; parts: DetectedPart[]; images: Map<string, PartImage> }

/** Reads the part list and every part PNG. `replace` puts another image in place of one part (used to check a save before it is written). */
async function load(dir: string, replace?: { id: string; image: PartImage }): Promise<Loaded> {
  const ids = listPartIds(dir);
  const listed = readJson<DetectedPart[]>(path.join(dir, 'parts.json'));
  const meta = new Map<string, Partial<DetectedPart>>(listed?.map((p) => [p.id, p]) ?? []);
  const partIds = listed ? listed.map((p) => p.id).filter((id) => ids.includes(id)) : ids;
  const images = new Map<string, PartImage>();
  for (const id of partIds) images.set(id, replace?.id === id ? replace.image : await loadPng(path.join(dir, `${id}.png`)));
  const parts: DetectedPart[] = partIds.map((id) => ({
    id,
    label: meta.get(id)?.label ?? resolveLabel(id.replace(/_\d+$/, '')),
    confidence: meta.get(id)?.confidence ?? 1,
    bbox: meta.get(id)?.bbox ?? { x: 0, y: 0, width: images.get(id)!.width, height: images.get(id)!.height },
  }));
  return { listed, partIds, parts, images };
}

function toInfo(l: Loaded, checks: PartCheck[]): PartInfo[] {
  return l.parts.map((p, i) => ({
    id: p.id,
    label: p.label,
    width: l.images.get(p.id)!.width,
    height: l.images.get(p.id)!.height,
    ...(l.listed ? { bbox: p.bbox, confidence: p.confidence } : {}),
    passed: checks[i].passed,
    failures: checks[i].failures,
  }));
}

/** checks.json text. Same format as `parts check` (checkDir). */
export const checksText = (checks: PartCheck[]) => JSON.stringify(checks, null, 2) + '\n';

/**
 * Reads a parts folder. Parts come from parts.json when it exists. Otherwise (a folder with boxes.json only)
 * every PNG is a part and its label is resolved from the file name ('hair_back' has no label, so 'unknown').
 * checks.json is used when it is newer than every PNG and lists the same parts. Otherwise the parts are
 * checked in memory. This function never writes.
 */
export async function readFolder(dir: string): Promise<PartInfo[]> {
  const l = await load(dir);
  const checksFile = path.join(dir, 'checks.json');
  let checks = readJson<PartCheck[]>(checksFile);
  if (checks) {
    const t = fs.statSync(checksFile).mtimeMs;
    const fresh = l.partIds.every((id) => fs.statSync(path.join(dir, `${id}.png`)).mtimeMs <= t)
      && checks.length === l.partIds.length && checks.every((c, i) => c.id === l.partIds[i]);
    if (!fresh) checks = undefined;
  }
  checks ??= checkImages(l.parts, l.images);
  return toInfo(l, checks);
}

/**
 * Checks the folder as it is with `image` in place of part `id`. Returns the checks and the part list without writing anything.
 * The result equals `parts check` of the folder after the image is saved (parts.json: the same checkImages call as checkDir).
 */
export async function checkWith(dir: string, id: string, image: PartImage): Promise<{ checks: PartCheck[]; parts: PartInfo[] }> {
  const l = await load(dir, { id, image });
  const checks = checkImages(l.parts, l.images);
  return { checks, parts: toInfo(l, checks) };
}

/** Checks the folder as it is, in memory. Same checks as `checkWith` without a replaced image. */
export async function checkFolder(dir: string): Promise<{ checks: PartCheck[]; parts: PartInfo[] }> {
  const l = await load(dir);
  const checks = checkImages(l.parts, l.images);
  return { checks, parts: toInfo(l, checks) };
}
