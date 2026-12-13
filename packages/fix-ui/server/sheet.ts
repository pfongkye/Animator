import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { detectPartsWithCrops, writeResult, checkDir, LABELS, type Label } from '../../parts/src/index.js';
import type { BBox, DetectedPart, DetectResult, PartCrop } from '../../parts/src/types.js';

export interface Flags {
  trimMouthFlicks: boolean;
  cleanMouthInterior: boolean;
}

export type Edit =
  | { op: 'relabel'; id: string; label: Label }
  | { op: 'drop'; id: string }
  | { op: 'merge'; ids: string[] }
  | { op: 'box'; id: string; bbox: BBox };

export interface SheetBox extends DetectedPart {
  /** Pixels with alpha above 0. The merge takes its label and id from the piece with the largest area. */
  area: number;
}

/** An opened sheet: the file bytes, the decoded pixels and the detection result. */
export interface SheetSession {
  bytes: Buffer;
  width: number;
  height: number;
  rgb: Uint8Array;
  flags: Flags;
  result: DetectResult;
}

export class EditError extends Error {}

export async function openSheet(bytes: Buffer, flags: Flags): Promise<SheetSession> {
  const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const result = await detectPartsWithCrops(new Uint8Array(bytes), flags);
  return { bytes, width: info.width, height: info.height, rgb: new Uint8Array(data), flags, result };
}

export function areaOf(crop: PartCrop): number {
  let n = 0;
  for (let i = 3; i < crop.rgba.length; i += 4) if (crop.rgba[i] > 0) n++;
  return n;
}

export function boxesOf(s: SheetSession): SheetBox[] {
  return s.result.parts.map((p, i) => ({ ...p, area: areaOf(s.result.crops[i]) }));
}

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

/** Pixels of the sheet region, opaque. The sheet background stays in the crop (see README). */
function cutRegion(s: SheetSession, b: BBox): PartCrop & { id: '' } {
  const rgba = new Uint8Array(b.width * b.height * 4);
  for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) {
    const src = ((b.y + y) * s.width + b.x + x) * 3, o = (y * b.width + x) * 4;
    rgba[o] = s.rgb[src]; rgba[o + 1] = s.rgb[src + 1]; rgba[o + 2] = s.rgb[src + 2]; rgba[o + 3] = 255;
  }
  return { id: '', rgba, width: b.width, height: b.height };
}

/** Applies the edits in order to a copy of the detection result. Throws EditError on a bad edit. */
export function applyEdits(s: SheetSession, edits: Edit[]): DetectResult {
  const parts = s.result.parts.map((p) => ({ ...p, bbox: { ...p.bbox } }));
  const crops = s.result.crops.map((c) => ({ ...c }));
  const find = (id: unknown) => {
    const i = parts.findIndex((p) => p.id === id);
    if (i < 0) throw new EditError(`unknown part ${String(id)}`);
    return i;
  };
  for (const e of edits) {
    if (e.op === 'relabel') {
      if (!(LABELS as readonly string[]).includes(e.label)) throw new EditError(`unknown label ${String(e.label)}`);
      parts[find(e.id)].label = e.label;
    } else if (e.op === 'drop') {
      const i = find(e.id);
      parts.splice(i, 1);
      crops.splice(i, 1);
    } else if (e.op === 'box') {
      const i = find(e.id), b = e.bbox;
      if (!b || ![b.x, b.y, b.width, b.height].every(isInt) || b.width < 1 || b.height < 1
        || b.x < 0 || b.y < 0 || b.x + b.width > s.width || b.y + b.height > s.height) {
        throw new EditError(`box must be whole px inside the ${s.width}x${s.height} sheet`);
      }
      parts[i].bbox = { x: b.x, y: b.y, width: b.width, height: b.height };
      crops[i] = { ...cutRegion(s, b), id: parts[i].id };
    } else if (e.op === 'merge') {
      if (!Array.isArray(e.ids) || new Set(e.ids).size < 2) throw new EditError('merge needs two or more different parts');
      const idx = e.ids.map(find);
      const areas = idx.map((i) => areaOf(crops[i]));
      // Largest piece by pixel area. A tie goes to the piece that comes first in the list.
      const keep = idx[areas.indexOf(Math.max(...areas))];
      const x0 = Math.min(...idx.map((i) => parts[i].bbox.x)), y0 = Math.min(...idx.map((i) => parts[i].bbox.y));
      const x1 = Math.max(...idx.map((i) => parts[i].bbox.x + crops[i].width)), y1 = Math.max(...idx.map((i) => parts[i].bbox.y + crops[i].height));
      const w = x1 - x0, h = y1 - y0;
      const rgba = new Uint8Array(w * h * 4);
      // Paste each piece at its sheet position, in list order. Pixels with alpha 0 leave what is below.
      for (const i of [...idx].sort((a, b) => a - b)) {
        const c = crops[i], ox = parts[i].bbox.x - x0, oy = parts[i].bbox.y - y0;
        for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
          const src = (y * c.width + x) * 4;
          if (c.rgba[src + 3] === 0) continue;
          rgba.set(c.rgba.subarray(src, src + 4), ((y + oy) * w + x + ox) * 4);
        }
      }
      const merged: DetectedPart = { id: parts[keep].id, label: parts[keep].label, confidence: parts[keep].confidence, bbox: { x: x0, y: y0, width: w, height: h } };
      const mergedCrop: PartCrop = { id: merged.id, rgba, width: w, height: h };
      parts[keep] = merged;
      crops[keep] = mergedCrop;
      for (const i of idx.filter((i) => i !== keep).sort((a, b) => b - a)) { parts.splice(i, 1); crops.splice(i, 1); }
    } else {
      throw new EditError(`unknown edit ${JSON.stringify(e)}`);
    }
  }
  return { parts, crops };
}

/** Writes the parts folder (parts.json and one PNG per part) and runs `parts check` on it. */
export async function continueSheet(s: SheetSession, edits: Edit[], outDir: string): Promise<void> {
  const result = edits.length ? applyEdits(s, edits) : s.result;
  // Overwrite removes only PNGs that the folder's previous parts.json listed as parts and the new result lacks.
  // Any other PNG (photos, *.orig.png, folders without parts.json) is not ours and stays.
  const prev = path.join(outDir, 'parts.json');
  if (fs.existsSync(prev)) {
    let old: { id?: unknown }[] = [];
    try { old = JSON.parse(fs.readFileSync(prev, 'utf8')); } catch { /* unreadable: delete nothing */ }
    const keep = new Set(result.parts.map((p) => p.id));
    for (const p of Array.isArray(old) ? old : []) {
      if (typeof p?.id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(p.id) || keep.has(p.id)) continue;
      fs.rmSync(path.join(outDir, `${p.id}.png`), { force: true });
    }
  }
  await writeResult(outDir, result);
  await checkDir(outDir);
}
