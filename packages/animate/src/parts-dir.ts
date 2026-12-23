import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UsageError } from './args.js';
import { parseApproved, type Waiver } from './report.js';

/** Parts without which a character cannot be placed and rigged. */
export const REQUIRED_LABELS = ['face', 'eyewhite', 'iris', 'brow', 'nose', 'mouth_keyed', 'mouth_interior', 'body'] as const;

export interface ApprovedParts {
  /** Part PNG file names listed in approved.json ('body.png'). */
  files: string[];
  waivers: Waiver[];
  approvedAt: string;
  /** approved.json records a layout.json hash: the layout was edited in the fix UI. */
  layoutEdited: boolean;
}

const sha256 = (file: string): string => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/**
 * Reads a parts folder approved in the fix UI. Every part PNG must match its sha256 in approved.json,
 * so the video shows exactly what was approved. Throws UsageError otherwise.
 */
export function readApprovedPartsDir(dir: string, approvedFile = path.join(dir, 'approved.json')): ApprovedParts {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new UsageError(`parts folder not found: ${dir}`);
  if (!fs.existsSync(approvedFile)) throw new UsageError(`no ${approvedFile}: approve the character in the fix UI first`);
  let json: { approvedAt?: unknown; parts?: unknown; layout?: unknown };
  let waivers: Waiver[];
  try {
    json = JSON.parse(fs.readFileSync(approvedFile, 'utf8'));
    waivers = parseApproved(json);
  } catch (e) { throw new UsageError(`cannot read ${approvedFile}: ${(e as Error).message}`); }
  const parts = json.parts;
  if (!parts || typeof parts !== 'object' || Array.isArray(parts)) throw new UsageError(`${approvedFile}: "parts" must map file names to sha256`);
  const hashes = parts as Record<string, unknown>;

  for (const [name, hash] of Object.entries(hashes)) {
    const file = path.join(dir, path.basename(name));
    if (!fs.existsSync(file)) throw new UsageError(`${name} is in approved.json but not in ${dir}`);
    if (sha256(file) !== hash) throw new UsageError(`${name} changed after approval: approve the character again in the fix UI`);
  }
  for (const f of fs.readdirSync(dir)) {
    if (f.endsWith('.png') && !f.endsWith('.orig.png') && !(f in hashes)) throw new UsageError(`${f} is not in approved.json: approve the character again in the fix UI`);
  }
  const absent = REQUIRED_LABELS.filter((l) => !(`${l}.png` in hashes));
  if (absent.length) throw new UsageError(`the parts folder has no ${absent.join(', ')}`);

  return {
    files: Object.keys(hashes),
    waivers,
    approvedAt: typeof json.approvedAt === 'string' ? json.approvedAt : '',
    layoutEdited: json.layout !== null && json.layout !== undefined,
  };
}
