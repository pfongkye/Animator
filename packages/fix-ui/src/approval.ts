// Approval bar: Known problems panel, Approve button, confirmation and the "known problem" markers.
// The server decides the failures (GET /api/approval). Nothing is written until the novice confirms.
import { api, h } from './dom.js';

interface FailureRow { part: string; label: string; rule: string; message: string; measured: number; limit: number; plain: string; whatYouWillSee: string }
interface Waived { part: string; rule: string; measured: number; limit: number; reason: string; waivedAt: string }
interface Approved { approvedAt: string; parts: Record<string, string>; layout: string | null; waived: Waived[] }

/** Marker text. Exact text from the spec. */
export const MARKER_TEXT = 'known problem';

export const approval = (() => {
  const root = document.getElementById('approval-bar')!;
  let approved: Approved | null = null;
  let failures: FailureRow[] = [];
  const reasons = new Map<string, string>();
  let onChange: () => void = () => {};
  let error = '';
  let confirming = false;
  let dialog: HTMLElement | undefined;

  const key = (f: { part: string; rule: string }) => `${f.part}/${f.rule}`;
  const typed = (f: FailureRow) => (reasons.get(key(f)) ?? '').trim();
  const ready = () => failures.every((f) => typed(f));
  const n = () => failures.length;
  const buttonText = () => n() === 0 ? 'Approve' : n() === 1 ? 'Approve with 1 known problem' : `Approve with ${n()} known problems`;

  async function write(): Promise<void> {
    error = '';
    try {
      const r = await api<{ approved: Approved }>('/api/approve', { reasons: Object.fromEntries(reasons) });
      approved = r.approved;
    } catch (e) { error = (e as Error).message; }
    closeDialog();
    paint();
    onChange();
  }

  function closeDialog(): void { dialog?.remove(); dialog = undefined; confirming = false; }

  function confirm(): void {
    confirming = true;
    dialog = h('div', { class: 'modal', dataset: { testid: 'confirmation' } },
      h('div', { class: 'dialog', role: 'dialog' },
        h('h2', {}, n() === 1 ? 'Approve with 1 known problem?' : `Approve with ${n()} known problems?`),
        ...failures.map((f) => h('div', { class: 'failure', dataset: { testid: 'confirm-row', part: f.part, rule: f.rule } },
          h('b', {}, `${f.part}: ${f.rule}`), h('span', {}, `Reason: ${typed(f)}`))),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'primary', dataset: { testid: 'confirm-approve' }, onclick: () => void write() }, buttonText()),
          h('button', { type: 'button', dataset: { testid: 'go-back' }, onclick: closeDialog }, 'Go back'))));
    document.body.append(dialog);
  }

  function paint(): void {
    root.replaceChildren();
    if (approved) {
      root.append(h('div', { class: 'approved', dataset: { testid: 'approved-summary' } },
        h('h2', {}, 'Approved'),
        h('p', { class: 'note' }, `${approved.approvedAt}. ${approved.waived.length ? `${approved.waived.length} waived: see the list below.` : 'All checks pass.'}`),
        ...approved.waived.map((w) => h('div', { class: 'failure', dataset: { testid: 'waived-row', part: w.part, rule: w.rule } },
          h('b', {}, `${w.part}: ${w.rule}`), h('span', { class: 'nums' }, `measured ${w.measured}, limit ${w.limit}`), h('span', {}, `Reason: ${w.reason}`)))));
      return;
    }
    if (n()) {
      const rows = failures.map((f) => {
        const area = h('textarea', { rows: 2, placeholder: 'Why can this stay?', value: reasons.get(key(f)) ?? '', dataset: { testid: 'reason', part: f.part, rule: f.rule } });
        area.addEventListener('input', () => { reasons.set(key(f), area.value); sync(); });
        return h('div', { class: 'failure', dataset: { testid: 'known-problem-row', part: f.part, rule: f.rule } },
          h('b', {}, `${f.part}: ${f.rule}`),
          h('span', { class: 'nums' }, `measured ${f.measured}, limit ${f.limit}`),
          h('span', { dataset: { testid: 'plain' } }, f.plain),
          h('span', { dataset: { testid: 'what-you-will-see' } }, h('i', {}, 'What you will see: '), f.whatYouWillSee),
          h('label', { class: 'note' }, 'Reason', area));
      });
      root.append(h('div', { dataset: { testid: 'known-problems-panel' } }, h('h2', {}, 'Known problems'), ...rows));
    }
    root.append(h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', disabled: !ready(), dataset: { testid: 'approve' }, onclick: () => (n() ? confirm() : void write()) }, buttonText())));
    if (error) root.append(h('p', { class: 'err', dataset: { testid: 'approval-error' } }, error));
  }

  /** Enables the button as the reasons change. The text areas keep focus. */
  function sync(): void {
    const b = root.querySelector<HTMLButtonElement>('[data-testid=approve]');
    if (b) b.disabled = !ready();
  }

  return {
    init(cb: () => void): void { onChange = cb; },
    /** Reads the approval and the failures again. Call after anything that can change them. */
    async refresh(): Promise<void> {
      const r = await api<{ approved: Approved | null; failures: FailureRow[] }>('/api/approval');
      approved = r.approved; failures = r.failures;
      if (approved) closeDialog();
      if (!confirming) paint();
      onChange();
    },
    /** The reason of a waived part, or undefined when it has no waiver. */
    reasonOf(part: string): string | undefined {
      const w = approved?.waived.filter((x) => x.part === part);
      if (!w?.length) return undefined;
      return w.length === 1 ? w[0].reason : w.map((x) => `${x.rule}: ${x.reason}`).join('\n');
    },
    waivedParts(): string[] { return [...new Set(approved?.waived.map((w) => w.part) ?? [])]; },
    /** The marker element, with the reason as its tooltip. */
    marker(part: string): HTMLElement | undefined {
      const reason = this.reasonOf(part);
      return reason === undefined ? undefined : h('span', { class: 'mark', title: reason, dataset: { testid: 'known-problem-marker', part } }, MARKER_TEXT);
    },
  };
})();
