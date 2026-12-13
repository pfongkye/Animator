// The layout file of a character: where each part sits on the canvas. Read and written by the layout editor.
import fs from 'node:fs';
import path from 'node:path';

export interface LayoutRow { role: string; src: string; cx: number; cy: number; w: number }
export interface LayoutFile { file: string; shape: 'wrapped' | 'flat'; rows: LayoutRow[] }
export type LayoutValues = Record<string, { src?: string; cx: number; cy: number; w: number }>;

/** Largest absolute value of cx, cy and w. Chosen: 100000 px. */
export const MAX_LAYOUT_VALUE = 100_000;

export class LayoutError extends Error {}

/** `<parts>/layout.json` first, then `<parts>/../layout.json` (the place of lab/chars/fox-parts-v3/layout.json). */
export function layoutPath(partsDir: string): string | undefined {
  return [path.join(partsDir, 'layout.json'), path.join(partsDir, '..', 'layout.json')].find((f) => fs.existsSync(f));
}

/** `landmarks.json` in the parts folder or its parent, or undefined. */
export function landmarksPath(partsDir: string): string | undefined {
  return [path.join(partsDir, 'landmarks.json'), path.join(partsDir, '..', 'landmarks.json')].find((f) => fs.existsSync(f));
}

const isEntry = (v: unknown): v is { src: string; cx: number; cy: number; w: number } =>
  !!v && typeof v === 'object' && typeof (v as any).src === 'string' && ['cx', 'cy', 'w'].every((k) => typeof (v as any)[k] === 'number');

/** The role map inside a parsed file: `{layout: {...}, warnings}` (the output of `parts place`) or a flat map (the layout of compose-args.json). */
function roleMap(data: unknown): { map: Record<string, unknown>; shape: 'wrapped' | 'flat' } {
  const d = data as Record<string, unknown>;
  if (d && typeof d === 'object' && d.layout && typeof d.layout === 'object') return { map: d.layout as Record<string, unknown>, shape: 'wrapped' };
  if (d && typeof d === 'object' && Object.keys(d).length && Object.values(d).every(isEntry)) return { map: d, shape: 'flat' };
  throw new LayoutError('layout.json has neither a "layout" map nor a flat map of {src, cx, cy, w}');
}

export function readLayout(file: string): LayoutFile {
  let data: unknown;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new LayoutError(`layout.json is not valid JSON: ${(e as Error).message}`); }
  const { map, shape } = roleMap(data);
  const rows = Object.entries(map).filter(([, v]) => isEntry(v)).map(([role, v]) => ({ role, ...(v as { src: string; cx: number; cy: number; w: number }) })).map(({ role, src, cx, cy, w }) => ({ role, src, cx, cy, w }));
  return { file, shape, rows };
}

/** The `{ role: {src, cx, cy, w} }` map that Iki compose takes. */
export function composeLayout(file: string): Record<string, { src: string; cx: number; cy: number; w: number }> {
  return Object.fromEntries(readLayout(file).rows.map((r) => [r.role, { src: r.src, cx: r.cx, cy: r.cy, w: r.w }]));
}

/**
 * Checks `values` against the file and writes it. Rules:
 * every role must exist in the file, cx, cy and w must be finite numbers within +-MAX_LAYOUT_VALUE, w > 0,
 * a value that is a whole number in the file stays whole, and src (when sent) must equal the file's src.
 * Roles that are not sent keep their values. The file keeps its shape, key order, unknown keys (such as warnings),
 * indent and final newline.
 */
export function writeLayout(file: string, values: unknown): LayoutFile {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new LayoutError('layout must be an object of roles');
  const text = fs.readFileSync(file, 'utf8');
  const data = JSON.parse(text);
  const { map } = roleMap(data);
  for (const [role, v] of Object.entries(values as Record<string, any>)) {
    const cur = map[role] as { src: string; cx: number; cy: number; w: number } | undefined;
    if (!cur || !isEntry(cur)) throw new LayoutError(`unknown role: ${role}`);
    if (!v || typeof v !== 'object') throw new LayoutError(`${role}: expected an object`);
    if (v.src !== undefined && v.src !== cur.src) throw new LayoutError(`${role}: src cannot change (${cur.src})`);
    for (const k of ['cx', 'cy', 'w'] as const) {
      const n = v[k];
      if (n === undefined) continue;
      if (typeof n !== 'number' || !Number.isFinite(n)) throw new LayoutError(`${role}.${k} must be a finite number`);
      if (Math.abs(n) > MAX_LAYOUT_VALUE) throw new LayoutError(`${role}.${k} must be within +-${MAX_LAYOUT_VALUE}`);
      if (k === 'w' && !(n > 0)) throw new LayoutError(`${role}.w must be greater than 0`);
      if (Number.isInteger(cur[k]) && !Number.isInteger(n)) throw new LayoutError(`${role}.${k} must be a whole number, as in the file`);
    }
  }
  for (const [role, v] of Object.entries(values as Record<string, any>)) {
    const cur = map[role] as Record<string, number>;
    for (const k of ['cx', 'cy', 'w']) if (v[k] !== undefined) cur[k] = v[k];
  }
  const indent = /^\{\r?\n([ \t]+)"/.exec(text)?.[1] ?? 1;
  const out = JSON.stringify(data, null, indent) + (text.endsWith('\n') ? '\n' : '');
  fs.writeFileSync(`${file}.tmp`, out);
  fs.renameSync(`${file}.tmp`, file);
  return readLayout(file);
}
