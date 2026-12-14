// AI-guided panel: one card per failure of the selected part with the plain-words sentence, the proposal, a before/after pair and Accept, Reject, Edit.
// Reject is client only. Nothing is written until Accept.
import { api, h } from './dom.js';

interface Proposal {
  rule: string; plain: string; whatYouWillSee: string; message: string; measured: number; limit: number;
  kind: 'pixel-fix' | 'redraw' | 'none';
  fix?: { name: string; params: { scale: number } };
  prompt?: string;
  note?: string;
}
interface Preview {
  id: string; kind: string; after: string; width: number; height: number;
  check: { passed: boolean; failures: { rule: string; measured: number; limit: number }[] };
  measuredAfter: number; passed: boolean;
}
interface Card { preview?: Preview; busy?: boolean; error?: string; editing?: boolean; prompt?: string; scale?: string }
interface Part { id: string; label: string; failures: { rule: string; measured: number }[] }

/** What each pixel fix does, in plain words. */
const FIX_TEXT: Record<string, string> = {
  'trim-mouth-flicks': 'Cut the small hooks off the mouth corners.',
  'clean-mouth-interior': 'Remove the dark outline inside the mouth.',
};

export interface AiHooks {
  /** Accept wrote the part. `data` is the answer of the server (parts and pipeline). */
  accepted(partId: string, data: any): void | Promise<void>;
  status(text: string): void;
}

export const ai = (() => {
  const root = h('div', { class: 'ai', dataset: { testid: 'ai-panel' } });
  let hooks: AiHooks;
  let part: Part | undefined;
  let key = '';
  let proposals: Proposal[] = [];
  let redrawName = '';
  let cards = new Map<string, Card>();
  let error = '';
  let stamp = Date.now();

  const card = (rule: string): Card => { let c = cards.get(rule); if (!c) { c = {}; cards.set(rule, c); } return c; };

  async function preview(p: Proposal): Promise<void> {
    const c = card(p.rule);
    c.busy = true; c.error = undefined; paint();
    try {
      const body = p.kind === 'redraw'
        ? { part: part!.id, rule: p.rule, prompt: c.prompt ?? p.prompt }
        : { part: part!.id, rule: p.rule, params: { scale: Number(c.scale ?? p.fix!.params.scale) } };
      c.preview = await api<Preview>('/api/proposal/preview', body);
    } catch (e) { c.error = (e as Error).message; c.preview = undefined; }
    c.busy = false; paint();
  }

  async function accept(p: Proposal): Promise<void> {
    const c = card(p.rule);
    if (!c.preview) return;
    c.busy = true; paint();
    try {
      const data = await api('/api/proposal/accept', { id: c.preview.id });
      cards = new Map(); key = '';
      await hooks.accepted(part!.id, data);
    } catch (e) { c.busy = false; c.error = (e as Error).message; paint(); }
  }

  /** Reject: forget the preview and the edits. No request, so no file changes. */
  function reject(p: Proposal): void { cards.delete(p.rule); paint(); }

  function cardEl(p: Proposal): HTMLElement {
    const c = card(p.rule);
    const t = (id: string) => ({ testid: id });
    const el = h('div', { class: 'proposal', dataset: { testid: 'proposal', rule: p.rule, kind: p.kind } },
      h('b', {}, p.rule),
      h('p', { class: 'plain', dataset: t('plain') }, p.plain),
      h('span', { class: 'nums', dataset: t('measured') }, `measured ${p.measured}, limit ${p.limit}`),
    );
    if (p.kind === 'none') { el.append(h('p', { class: 'note', dataset: t('no-proposal') }, p.note ?? '')); return el; }
    if (p.kind === 'pixel-fix') {
      el.append(h('p', { dataset: t('proposal-text') }, `Proposal: ${(FIX_TEXT[p.fix!.name] ?? p.fix!.name).replace(/\.$/, '')} (fix ${p.fix!.name}, scale ${c.scale ?? p.fix!.params.scale}).`));
      if (c.editing) {
        const input = h('input', { type: 'number', min: 1, max: 4, step: 0.5, value: c.scale ?? String(p.fix!.params.scale), dataset: t('scale-edit') });
        input.addEventListener('input', () => { c.scale = input.value; });
        el.append(h('label', { class: 'field' }, h('span', {}, 'scale'), input));
      }
    } else {
      el.append(h('p', { dataset: t('proposal-text') }, 'Proposal: draw this part again from this prompt.'));
      if (c.editing) {
        const ta = h('textarea', { rows: 9, value: c.prompt ?? p.prompt ?? '', dataset: t('prompt-edit') });
        ta.addEventListener('input', () => { c.prompt = ta.value; });
        el.append(ta);
      } else el.append(h('pre', { class: 'prompt', dataset: t('prompt-text') }, c.prompt ?? p.prompt ?? ''));
    }
    if (c.busy) el.append(h('p', { class: 'note', dataset: t('busy') }, p.kind === 'redraw' ? `Asking ${redrawName} to draw...` : 'Working...'));
    if (c.error) el.append(h('p', { class: 'err', dataset: t('proposal-error') }, c.error));
    if (c.preview) {
      const pv = c.preview;
      el.append(
        h('div', { class: 'ba' },
          h('figure', {}, h('img', { src: `/api/part/${encodeURIComponent(part!.id)}.png?t=${stamp}`, alt: 'before', dataset: t('before') }), h('figcaption', {}, 'Before')),
          h('figure', {}, h('img', { src: `data:image/png;base64,${pv.after}`, alt: 'after', dataset: t('after') }), h('figcaption', {}, 'After')),
        ),
        h('p', { class: pv.check.passed ? 'ok' : 'err', dataset: t('after-result') },
          `After: ${p.rule} measured ${pv.measuredAfter}, limit ${p.limit}. ${pv.check.passed ? 'All checks pass.' : `Still fails: ${pv.check.failures.map((f) => `${f.rule} ${f.measured}`).join(', ')}.`}`),
      );
    }
    const actions = h('div', { class: 'actions' });
    if (p.kind === 'redraw' && (!c.preview || c.editing)) actions.append(h('button', { type: 'button', disabled: !!c.busy, dataset: t('preview'), onclick: () => void preview(p) }, c.preview ? 'Draw again' : 'Draw it'));
    if (p.kind === 'pixel-fix' && c.editing) actions.append(h('button', { type: 'button', disabled: !!c.busy, dataset: t('preview'), onclick: () => void preview(p) }, 'Update preview'));
    actions.append(
      h('button', { type: 'button', class: 'primary', disabled: !c.preview || !!c.busy, dataset: t('accept'), onclick: () => void accept(p) }, 'Accept'),
      h('button', { type: 'button', disabled: !!c.busy, dataset: t('reject'), onclick: () => reject(p) }, 'Reject'),
      h('button', { type: 'button', class: c.editing ? 'on' : '', disabled: !!c.busy, dataset: t('edit'), onclick: () => { c.editing = !c.editing; paint(); } }, 'Edit'),
    );
    el.append(actions);
    return el;
  }

  function paint(): void {
    if (!part) { root.replaceChildren(h('p', { class: 'note' }, 'Select a part to see its proposals.')); return; }
    root.replaceChildren(
      h('h2', {}, `${part.id} `, h('span', { class: `badge ${part.failures.length ? 'fail' : 'pass'}` }, part.failures.length ? 'fail' : 'pass')),
      ...(error ? [h('p', { class: 'err', dataset: { testid: 'ai-error' } }, error)] : []),
      ...(part.failures.length ? [] : [h('p', { dataset: { testid: 'no-failures' } }, 'No failures. Nothing to propose.')]),
      ...proposals.map(cardEl),
      ...(proposals.length ? [h('p', { class: 'note', dataset: { testid: 'redraw-name' } }, redrawName === 'StubRedraw' ? 'Redraw: offline, recorded drawings (StubRedraw).' : `Redraw: ${redrawName}.`)] : []),
    );
  }

  /** Shows the proposals of `p`. Reloads only when the part or its failures changed. */
  async function show(p: Part | undefined): Promise<void> {
    const k = p ? `${p.id}:${p.failures.map((f) => `${f.rule}=${f.measured}`).join(',')}` : '';
    if (k === key) { paint(); return; }
    key = k; part = p; cards = new Map(); error = ''; proposals = []; stamp = Date.now();
    paint();
    if (!p) return;
    try {
      const r = await api<{ redraw: string; proposals: Proposal[] }>(`/api/proposals?part=${encodeURIComponent(p.id)}`);
      if (key !== k) return;
      proposals = r.proposals; redrawName = r.redraw;
      paint();
      for (const pr of proposals) if (pr.kind === 'pixel-fix') await preview(pr); // a pixel fix costs nothing, so its after image is shown at once
    } catch (e) { error = (e as Error).message; paint(); }
  }

  return { root, init(h2: AiHooks): void { hooks = h2; }, show };
})();
