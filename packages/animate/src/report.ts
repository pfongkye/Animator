export type ProblemSource = 'sheet' | 'part-check' | 'placement' | 'layers' | 'composed' | 'rig' | 'voice';

export interface Problem {
  source: ProblemSource;
  part?: string;
  rule?: string;
  message: string;
  /** The part needs a new drawing (it still fails after `parts fix`). */
  needsRegeneration?: boolean;
  /** Set when approved.json lists this part and rule. The run still reports the problem. */
  waived?: { reason: string };
}

export interface StepRecord {
  name: string;
  status: 'ok' | 'problem' | 'skipped' | 'failed';
  seconds: number;
  note?: string;
}

export interface Report {
  status: 'video' | 'stopped';
  stoppedAt?: string;
  stopReason?: string;
  sheet: string;
  line: string;
  lineIsDefault: boolean;
  voice: string;
  landmarks: string;
  landmarksIsDefault: boolean;
  mouthSheet?: string;
  approved?: string;
  steps: StepRecord[];
  problems: Problem[];
  video?: { path: string; seconds: number; bytes: number };
}

export interface Waiver { part: string; rule: string; reason: string }

/** Reads `waived` from an approved.json (specs/M1b-character-fix-ui.md). Throws on a malformed file. */
export function parseApproved(json: unknown): Waiver[] {
  const waived = (json as { waived?: unknown } | null)?.waived;
  if (waived === undefined) return [];
  if (!Array.isArray(waived)) throw new Error('approved.json: "waived" must be an array');
  return waived.map((w, i) => {
    const o = w as Record<string, unknown>;
    if (typeof o?.part !== 'string' || typeof o.rule !== 'string') throw new Error(`approved.json: waived[${i}] needs "part" and "rule"`);
    return { part: o.part, rule: o.rule, reason: typeof o.reason === 'string' ? o.reason : '' };
  });
}

/** Marks each problem that matches a waiver on part and rule. Problems stay in the list. */
export function applyWaivers(problems: Problem[], waivers: Waiver[]): Problem[] {
  return problems.map((p) => {
    const w = waivers.find((x) => x.part === p.part && x.rule === p.rule);
    return w ? { ...p, waived: { reason: w.reason } } : p;
  });
}

interface CheckLike { id: string; passed: boolean; failures: { rule: string; message: string }[]; needsRegeneration?: boolean }

/** One problem per failed rule of each part in a checks.json. */
export function checkProblems(checks: CheckLike[]): Problem[] {
  const out: Problem[] = [];
  for (const c of checks) {
    for (const f of c.failures) out.push({ source: 'part-check', part: c.id, rule: f.rule, message: f.message, needsRegeneration: c.needsRegeneration || undefined });
  }
  return out;
}

/**
 * Warning lines of the Iki tools. `compose_layers_from_parts` and `measure_layers` print them as "- text",
 * and `measure_layers` repeats them under "# checks". Duplicates are dropped.
 */
export function parseLayerNotes(...outputs: string[]): string[] {
  const seen = new Set<string>();
  for (const text of outputs) for (const line of text.split('\n')) {
    const m = /^- (.+)$/.exec(line.trim());
    if (m) seen.add(m[1]);
  }
  return [...seen];
}

/** Role name at the start of an Iki note ("hair_back: missing ..."), or undefined. */
export function noteRole(note: string): string | undefined {
  return /^([a-z_]+(?:_[LR])?):/.exec(note)?.[1];
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function renderMarkdown(r: Report): string {
  const L: string[] = [];
  L.push(`# Animate report: ${cell(r.sheet)}`, '');
  L.push(r.status === 'video' ? `Result: video written to \`${r.video!.path}\` (${r.video!.seconds.toFixed(1)} s, ${r.video!.bytes} bytes).` : `Result: stopped at **${r.stoppedAt}**. No video. ${r.stopReason}`, '');
  L.push('## Inputs', '');
  L.push(`- Line${r.lineIsDefault ? ' (default)' : ''}: ${JSON.stringify(r.line)}`);
  L.push(`- Voice: ${r.voice}`);
  L.push(`- Landmarks: \`${r.landmarks}\`${r.landmarksIsDefault ? ' (default: the fox landmarks, so every part is placed with the fox proportions)' : ''}`);
  if (r.mouthSheet) L.push(`- Mouth taken from: \`${r.mouthSheet}\``);
  if (r.approved) L.push(`- Approval file: \`${r.approved}\``);
  L.push('');
  const open = r.problems.filter((p) => !p.waived);
  const waived = r.problems.filter((p) => p.waived);
  L.push(`## Known problems: ${open.length}`, '');
  if (!open.length) L.push('None.', '');
  else {
    L.push('| Source | Part | Rule | Problem |', '|---|---|---|---|');
    for (const p of open) L.push(`| ${p.source} | ${p.part ?? ''} | ${p.rule ?? ''} | ${cell(p.message)}${p.needsRegeneration ? ' (needs a new drawing)' : ''} |`);
    L.push('');
  }
  if (waived.length) {
    L.push(`## Waived by the approval file: ${waived.length}`, '', '| Part | Rule | Reason |', '|---|---|---|');
    for (const p of waived) L.push(`| ${p.part} | ${p.rule} | ${cell(p.waived!.reason || '(none given)')} |`);
    L.push('');
  }
  L.push('## Steps', '', '| Step | Result | Seconds | Note |', '|---|---|---|---|');
  for (const s of r.steps) L.push(`| ${s.name} | ${s.status} | ${s.seconds.toFixed(1)} | ${cell(s.note ?? '')} |`);
  L.push('');
  return L.join('\n');
}
