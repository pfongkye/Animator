// Approval: approved.json in the parts folder (name chosen). Format: specs/M1b-character-fix-ui.md "Approval".
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { listPartIds, readFolder } from './folder.js';
import { layoutPath } from './layout.js';
import { plainText, whatYouWillSee } from '../../parts/src/redraw/rules-text.js';

export const APPROVED_FILE = 'approved.json';

export interface Waived { part: string; rule: string; measured: number; limit: number; reason: string; waivedAt: string }
export interface Approved {
  approvedAt: string;
  /** sha256 of each part PNG, keyed by file name ('body.png'). */
  parts: Record<string, string>;
  /** sha256 of layout.json (the file layoutPath finds), or null when the character has none. */
  layout: string | null;
  waived: Waived[];
}
export interface FailureRow {
  part: string; label: string; rule: string; message: string; measured: number; limit: number; plain: string; whatYouWillSee: string;
}

export class ApprovalError extends Error {}

const sha256 = (file: string): string => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export function readApproved(dir: string): Approved | null {
  try { return JSON.parse(fs.readFileSync(path.join(dir, APPROVED_FILE), 'utf8')) as Approved; } catch { return null; }
}

/** Deletes approved.json (and with it every waiver). Used after any part save. */
export function clearApproved(dir: string): void {
  fs.rmSync(path.join(dir, APPROVED_FILE), { force: true });
}

/** Every failure that stays now, in part order, as checks.json lists them. A part that passed has none. */
export async function currentFailures(dir: string): Promise<FailureRow[]> {
  const rows: FailureRow[] = [];
  for (const p of await readFolder(dir)) {
    for (const f of p.failures) {
      rows.push({ part: p.id, label: p.label, rule: f.rule, message: f.message, measured: f.measured, limit: f.limit, plain: plainText(f.rule), whatYouWillSee: whatYouWillSee(f.rule, p.label) });
    }
  }
  return rows;
}

/**
 * Writes approved.json. `reasons` maps '<part>/<rule>' to the typed reason. Every remaining failure needs a
 * reason that is not blank after trim, otherwise nothing is written.
 */
export async function approve(dir: string, reasons: unknown): Promise<Approved> {
  const typed = (reasons && typeof reasons === 'object' ? reasons : {}) as Record<string, unknown>;
  const failures = await currentFailures(dir);
  const now = new Date().toISOString();
  const waived: Waived[] = failures.map((f) => {
    const r = typed[`${f.part}/${f.rule}`];
    if (typeof r !== 'string' || !r.trim()) throw new ApprovalError(`${f.part}/${f.rule} needs a reason`);
    return { part: f.part, rule: f.rule, measured: f.measured, limit: f.limit, reason: r.trim(), waivedAt: now };
  });
  const layout = layoutPath(dir);
  const approved: Approved = {
    approvedAt: now,
    parts: Object.fromEntries(listPartIds(dir).map((id) => [`${id}.png`, sha256(path.join(dir, `${id}.png`))])),
    layout: layout ? sha256(layout) : null,
    waived,
  };
  const file = path.join(dir, APPROVED_FILE);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(approved, null, 2) + '\n');
  fs.renameSync(`${file}.tmp`, file);
  return approved;
}
