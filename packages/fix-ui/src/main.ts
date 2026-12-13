// Character fix UI, PR A: open a parts folder, open a whole sheet, cut step, show checks.
// No framework. The canvas draws the part or the sheet. Everything else is plain DOM.

const LABELS = ['face', 'hair_front', 'eyewhite', 'iris', 'brow', 'nose', 'mouth_keyed', 'mouth_interior', 'body', 'unknown'] as const;
/** A box under this confidence is marked "check this label". Value from the spec. */
const CHECK_BELOW = 0.5;
/** An opaque pixel has alpha at or above this. Same value as `opaqueAlpha` in packages/parts/src/rules.ts. */
const OPAQUE_ALPHA = 128;

interface BBox { x: number; y: number; width: number; height: number }
interface Failure { rule: string; message: string; measured: number; limit: number }
interface PartInfo { id: string; label: string; width: number; height: number; passed: boolean; failures: Failure[] }
interface Box { id: string; label: string; confidence: number; bbox: BBox; area: number }
type Edit =
  | { op: 'relabel'; id: string; label: string }
  | { op: 'drop'; id: string }
  | { op: 'merge'; ids: string[] }
  | { op: 'box'; id: string; bbox: BBox };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('canvas');
const ctx = canvas.getContext('2d')!;
const panel = $('panel'), list = $('list'), hint = $('hint'), status = $('status');

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = String(v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else (el as unknown as Record<string, unknown>)[k] = v;
  }
  el.append(...kids);
  return el;
}

async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw Object.assign(new Error(json.error ?? res.statusText), { status: res.status });
  return json as T;
}

// ---------- state ----------
type View = 'empty' | 'parts' | 'sheet';
let view: View = 'empty';
let needsOutDir = false;
let parts: PartInfo[] = [];
let selectedPart: string | undefined;
let partImg: HTMLImageElement | undefined;
let edgeTouch: { edges: string[]; pixels: number; segments: { edge: string; a: number; b: number }[] } | undefined;

let sheetImg: HTMLImageElement | undefined;
let sheetSize = { width: 0, height: 0 };
let boxes: Box[] = [];
let edits: Edit[] = [];
let selectedBoxes = new Set<string>();
let outDir = '';
let busy = false;
let message = '';

const flagTrim = $<HTMLInputElement>('flag-trim'), flagClean = $<HTMLInputElement>('flag-clean');

// ---------- layout ----------
function resizeCanvas(): void {
  const r = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width)), hgt = Math.max(1, Math.round(r.height));
  if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; }
}

function fit(w: number, hgt: number): { scale: number; ox: number; oy: number } {
  const pad = 16;
  const scale = Math.min((canvas.width - 2 * pad) / w, (canvas.height - 2 * pad) / hgt);
  return { scale, ox: Math.round((canvas.width - w * scale) / 2), oy: Math.round((canvas.height - hgt * scale) / 2) };
}

function checker(x: number, y: number, w: number, hgt: number): void {
  const s = 10;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, hgt); ctx.clip();
  for (let j = 0; j * s < hgt; j++) for (let i = 0; i * s < w; i++) {
    ctx.fillStyle = (i + j) % 2 ? '#e0e0e0' : '#f8f8f8';
    ctx.fillRect(x + i * s, y + j * s, s, s);
  }
  ctx.restore();
}

// ---------- drawing ----------
function draw(): void {
  resizeCanvas();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#cfd8dc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (view === 'parts') drawPart();
  else if (view === 'sheet') drawSheet();
}

function drawPart(): void {
  if (!partImg) return;
  const { naturalWidth: w, naturalHeight: hgt } = partImg;
  const { scale, ox, oy } = fit(w, hgt);
  checker(ox, oy, w * scale, hgt * scale);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(partImg, ox, oy, w * scale, hgt * scale);
  if (edgeTouch) {
    // Red bars just outside the image, along each run of opaque pixels on a touching edge.
    ctx.fillStyle = 'rgba(229, 57, 53, 0.95)';
    const t = 5;
    for (const sg of edgeTouch.segments) {
      const rx = ox + sg.a * scale, rw = (sg.b - sg.a + 1) * scale;
      if (sg.edge === 'top') ctx.fillRect(rx, oy - t, rw, t);
      else if (sg.edge === 'bottom') ctx.fillRect(rx, oy + hgt * scale, rw, t);
      else if (sg.edge === 'left') ctx.fillRect(ox - t, oy + sg.a * scale, t, rw);
      else ctx.fillRect(ox + w * scale, oy + sg.a * scale, t, rw);
    }
  }
}

const COLORS = ['#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#00acc1', '#e53935', '#6d4c41', '#3949ab', '#7cb342', '#546e7a'];
const colorOf = (label: string) => COLORS[Math.max(0, LABELS.indexOf(label as (typeof LABELS)[number]))];

function drawSheet(): void {
  if (!sheetImg) return;
  const { scale, ox, oy } = fit(sheetSize.width, sheetSize.height);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(sheetImg, ox, oy, sheetSize.width * scale, sheetSize.height * scale);
  ctx.font = '12px sans-serif';
  ctx.textBaseline = 'top';
  for (const b of boxes) {
    const sel = selectedBoxes.has(b.id);
    const x = ox + b.bbox.x * scale, y = oy + b.bbox.y * scale, w = b.bbox.width * scale, hgt = b.bbox.height * scale;
    ctx.strokeStyle = colorOf(b.label);
    ctx.lineWidth = sel ? 3 : 2;
    ctx.strokeRect(x, y, w, hgt);
    const lines = [`${b.label} ${b.confidence}`];
    if (b.confidence < CHECK_BELOW) lines.push('check this label');
    const tw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 8;
    ctx.fillStyle = colorOf(b.label);
    ctx.fillRect(x, y - 2 - lines.length * 15 > 0 ? y - lines.length * 15 : y + hgt, tw, lines.length * 15);
    ctx.fillStyle = '#fff';
    const ty = y - lines.length * 15 > 0 ? y - lines.length * 15 : y + hgt;
    lines.forEach((l, i) => ctx.fillText(l, x + 4, ty + 2 + i * 15));
    if (sel) {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
      for (const [hx, hy] of handles(x, y, w, hgt)) { ctx.fillRect(hx - 4, hy - 4, 8, 8); ctx.strokeRect(hx - 4, hy - 4, 8, 8); }
    }
  }
}

function handles(x: number, y: number, w: number, hgt: number): [number, number][] {
  return [[x, y], [x + w, y], [x, y + hgt], [x + w, y + hgt]];
}

// ---------- parts view ----------
async function loadParts(): Promise<void> {
  const r = await api<{ dir: string; parts: PartInfo[] }>('/api/parts');
  parts = r.parts;
  view = 'parts';
  if (selectedPart && !parts.some((p) => p.id === selectedPart)) selectedPart = undefined;
  render();
  if (selectedPart) await selectPart(selectedPart);
}

async function selectPart(id: string): Promise<void> {
  selectedPart = id;
  const img = new Image();
  img.src = `/api/part/${encodeURIComponent(id)}.png`;
  await img.decode();
  partImg = img;
  edgeTouch = measureEdges(img);
  render();
}

/** Finds the image edges that opaque pixels touch. Returns the runs of opaque pixels on each touching edge. */
function measureEdges(img: HTMLImageElement) {
  const w = img.naturalWidth, hgt = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w; c.height = hgt;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, hgt).data;
  const op = (x: number, y: number) => d[(y * w + x) * 4 + 3] >= OPAQUE_ALPHA;
  const edges: string[] = [];
  const segments: { edge: string; a: number; b: number }[] = [];
  const runs = (name: string, n: number, at: (i: number) => [number, number]) => {
    let start = -1, any = false;
    for (let i = 0; i <= n; i++) {
      const on = i < n && op(...at(i));
      if (on && start < 0) start = i;
      if (!on && start >= 0) { segments.push({ edge: name, a: start, b: i - 1 }); start = -1; any = true; }
    }
    if (any) edges.push(name);
  };
  runs('top', w, (i) => [i, 0]);
  runs('bottom', w, (i) => [i, hgt - 1]);
  runs('left', hgt, (i) => [0, i]);
  runs('right', hgt, (i) => [w - 1, i]);
  let pixels = 0;
  for (let x = 0; x < w; x++) for (let y = 0; y < hgt; y++) if ((x === 0 || y === 0 || x === w - 1 || y === hgt - 1) && op(x, y)) pixels++;
  return edges.length ? { edges, pixels, segments } : undefined;
}

// Rules with a location drawn on the part. The rest show in the panel only.
const OVERLAY_RULES = new Set(['edge-touch']);

function renderPartPanel(): void {
  panel.replaceChildren();
  const p = parts.find((q) => q.id === selectedPart);
  if (!p) { panel.append(h('p', { class: 'note' }, 'Select a part to see its checks.')); return; }
  panel.append(
    h('h2', {}, p.id, ' ', h('span', { class: `badge ${p.passed ? 'pass' : 'fail'}` }, p.passed ? 'pass' : 'fail')),
    h('p', { class: 'note' }, `label ${p.label}, ${p.width} x ${p.height} px`),
  );
  if (!p.failures.length) panel.append(h('p', { dataset: { testid: 'no-failures' } }, 'No failures.'));
  for (const f of p.failures) {
    panel.append(h('div', { class: 'failure', dataset: { testid: 'failure-row', rule: f.rule } },
      h('b', {}, f.rule),
      h('span', {}, f.message),
      h('span', { class: 'nums' }, `measured ${f.measured}, limit ${f.limit}`),
      h('span', { class: 'note' }, OVERLAY_RULES.has(f.rule) ? 'Drawn on the part in red.' : 'Panel only, no overlay for this rule.'),
    ));
  }
  if (p.failures.some((f) => f.rule === 'edge-touch') && edgeTouch) {
    panel.append(h('p', { dataset: { testid: 'overlay-edges' } }, `Touching edge: ${edgeTouch.edges.join(', ')} (${edgeTouch.pixels} px)`));
  }
}

function renderPartsList(): void {
  list.replaceChildren(h('h2', {}, `Parts (${parts.length})`));
  for (const p of parts) {
    list.append(h('div', {
      class: `row${p.id === selectedPart ? ' selected' : ''}`,
      dataset: { testid: 'part-row', id: p.id },
      onclick: () => void selectPart(p.id),
    }, h('span', { class: 'name' }, p.id), h('span', { class: `badge ${p.passed ? 'pass' : 'fail'}`, dataset: { testid: 'badge' } }, p.passed ? 'pass' : 'fail')));
  }
}

// ---------- sheet view ----------
async function loadSheet(): Promise<void> {
  const r = await api<{ width: number; height: number; flags: { trimMouthFlicks: boolean; cleanMouthInterior: boolean }; boxes: Box[] }>('/api/sheet');
  applySheet(r);
  const img = new Image();
  img.src = `/api/sheet.png?t=${Date.now()}`;
  await img.decode();
  sheetImg = img;
  view = 'sheet';
  render();
}

function applySheet(r: { width: number; height: number; flags: { trimMouthFlicks: boolean; cleanMouthInterior: boolean }; boxes: Box[] }): void {
  sheetSize = { width: r.width, height: r.height };
  boxes = r.boxes;
  edits = [];
  selectedBoxes = new Set();
  flagTrim.checked = r.flags.trimMouthFlicks;
  flagClean.checked = r.flags.cleanMouthInterior;
}

function pushEdit(e: Edit): void {
  const last = edits[edits.length - 1];
  if (e.op === 'box' && last?.op === 'box' && last.id === e.id) edits[edits.length - 1] = e;
  else edits.push(e);
}

function setBox(b: Box, bbox: BBox): void {
  b.bbox = bbox;
  pushEdit({ op: 'box', id: b.id, bbox: { ...bbox } });
  render();
}

function mergeSelected(): void {
  const sel = boxes.filter((b) => selectedBoxes.has(b.id));
  if (sel.length < 2) return;
  // Same rule as the server: largest pixel area gives id, label and confidence.
  const keep = sel.reduce((a, b) => (b.area > a.area ? b : a));
  const x0 = Math.min(...sel.map((b) => b.bbox.x)), y0 = Math.min(...sel.map((b) => b.bbox.y));
  const x1 = Math.max(...sel.map((b) => b.bbox.x + b.bbox.width)), y1 = Math.max(...sel.map((b) => b.bbox.y + b.bbox.height));
  pushEdit({ op: 'merge', ids: boxes.filter((b) => selectedBoxes.has(b.id)).map((b) => b.id) });
  keep.bbox = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  keep.area = sel.reduce((n, b) => n + b.area, 0);
  boxes = boxes.filter((b) => b === keep || !selectedBoxes.has(b.id));
  selectedBoxes = new Set([keep.id]);
  render();
}

function dropBox(b: Box): void {
  pushEdit({ op: 'drop', id: b.id });
  boxes = boxes.filter((x) => x !== b);
  selectedBoxes.delete(b.id);
  render();
}

function numberField(label: string, value: number, onChange: (v: number) => void): HTMLElement {
  const input = h('input', { type: 'number', step: 1, value: String(value), dataset: { testid: `box-${label}` } });
  input.addEventListener('change', () => onChange(Math.round(Number(input.value))));
  return h('label', { class: 'field' }, h('span', {}, label), input);
}

function renderSheetPanel(): void {
  panel.replaceChildren();
  const sel = boxes.filter((b) => selectedBoxes.has(b.id));
  panel.append(h('h2', {}, 'Cut step'), h('p', { class: 'note' }, `Sheet ${sheetSize.width} x ${sheetSize.height} px, ${boxes.length} boxes. Click a box to select it. Shift-click adds to the selection.`));
  if (sel.length === 1) {
    const b = sel[0];
    const select = h('select', { dataset: { testid: 'label-select' } }, ...LABELS.map((l) => h('option', { value: l, selected: l === b.label }, l)));
    select.addEventListener('change', () => { pushEdit({ op: 'relabel', id: b.id, label: select.value }); b.label = select.value; render(); });
    panel.append(
      h('h2', {}, b.id),
      h('p', { dataset: { testid: 'box-confidence' } }, `confidence ${b.confidence} `, ...(b.confidence < CHECK_BELOW ? [h('span', { class: 'mark', dataset: { testid: 'check-mark' } }, 'check this label')] : [])),
      h('label', { class: 'field' }, h('span', {}, 'label'), select),
      numberField('x', b.bbox.x, (v) => setBox(b, { ...b.bbox, x: v })),
      numberField('y', b.bbox.y, (v) => setBox(b, { ...b.bbox, y: v })),
      numberField('width', b.bbox.width, (v) => setBox(b, { ...b.bbox, width: v })),
      numberField('height', b.bbox.height, (v) => setBox(b, { ...b.bbox, height: v })),
      h('p', { class: 'note' }, 'Changing the box cuts the part again from the sheet, with the sheet background.'),
    );
  } else if (sel.length > 1) {
    panel.append(h('p', {}, `${sel.length} boxes selected.`));
  }
  panel.append(h('div', { class: 'actions' },
    h('button', { type: 'button', disabled: sel.length !== 1, dataset: { testid: 'drop' }, onclick: () => dropBox(sel[0]) }, 'Drop'),
    h('button', { type: 'button', disabled: sel.length < 2, dataset: { testid: 'merge' }, onclick: mergeSelected }, 'Merge'),
  ));
  if (needsOutDir) {
    const input = h('input', { type: 'text', value: outDir, placeholder: '/path/to/new-parts-folder', dataset: { testid: 'out-dir' } });
    input.addEventListener('input', () => { outDir = input.value; });
    panel.append(h('label', { class: 'field' }, h('span', {}, 'Output'), input));
  }
  panel.append(h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', disabled: busy, dataset: { testid: 'continue' }, onclick: () => void doContinue() }, 'Continue')));
  if (message) panel.append(h('p', { class: 'err', dataset: { testid: 'message' } }, message));
}

async function doContinue(overwrite = false): Promise<void> {
  busy = true; message = ''; render();
  try {
    const r = await api<{ dir: string }>('/api/sheet/continue', { edits, outDir, overwrite });
    selectedPart = undefined; partImg = undefined; edgeTouch = undefined;
    busy = false;
    await loadParts();
  } catch (e) {
    busy = false;
    if ((e as { status?: number }).status === 409 && !overwrite && confirm(`${(e as Error).message}. Overwrite it?`)) return doContinue(true);
    message = (e as Error).message;
    render();
  }
}

// ---------- canvas interaction (sheet) ----------
type Drag = { kind: 'move' | 'resize'; box: Box; start: BBox; px: number; py: number; corner: number };
let drag: Drag | undefined;

function toSheet(ev: MouseEvent): { x: number; y: number; scale: number } {
  const r = canvas.getBoundingClientRect();
  const { scale, ox, oy } = fit(sheetSize.width, sheetSize.height);
  return { x: (ev.clientX - r.left - ox) / scale, y: (ev.clientY - r.top - oy) / scale, scale };
}

canvas.addEventListener('mousedown', (ev) => {
  if (view !== 'sheet') return;
  const p = toSheet(ev);
  const only = boxes.length && selectedBoxes.size === 1 ? boxes.find((b) => selectedBoxes.has(b.id)) : undefined;
  if (only) {
    const { x, y, width: w, height: hgt } = only.bbox;
    const corners: [number, number][] = [[x, y], [x + w, y], [x, y + hgt], [x + w, y + hgt]];
    const c = corners.findIndex(([cx, cy]) => Math.abs(cx - p.x) * p.scale <= 6 && Math.abs(cy - p.y) * p.scale <= 6);
    if (c >= 0) { drag = { kind: 'resize', box: only, start: { ...only.bbox }, px: p.x, py: p.y, corner: c }; return; }
  }
  const hit = boxes.filter((b) => p.x >= b.bbox.x && p.x < b.bbox.x + b.bbox.width && p.y >= b.bbox.y && p.y < b.bbox.y + b.bbox.height)
    .sort((a, b) => a.bbox.width * a.bbox.height - b.bbox.width * b.bbox.height)[0];
  if (!hit) { if (!ev.shiftKey) selectedBoxes = new Set(); render(); return; }
  if (ev.shiftKey || ev.ctrlKey || ev.metaKey) { selectedBoxes.has(hit.id) ? selectedBoxes.delete(hit.id) : selectedBoxes.add(hit.id); }
  else selectedBoxes = new Set([hit.id]);
  if (selectedBoxes.size === 1 && selectedBoxes.has(hit.id)) drag = { kind: 'move', box: hit, start: { ...hit.bbox }, px: p.x, py: p.y, corner: -1 };
  render();
});

window.addEventListener('mousemove', (ev) => {
  if (!drag) return;
  const p = toSheet(ev);
  const dx = Math.round(p.x - drag.px), dy = Math.round(p.y - drag.py), s = drag.start;
  const clampX = (v: number) => Math.max(0, Math.min(sheetSize.width, v)), clampY = (v: number) => Math.max(0, Math.min(sheetSize.height, v));
  let bb: BBox;
  if (drag.kind === 'move') {
    bb = { ...s, x: Math.max(0, Math.min(sheetSize.width - s.width, s.x + dx)), y: Math.max(0, Math.min(sheetSize.height - s.height, s.y + dy)) };
  } else {
    let x0 = s.x, y0 = s.y, x1 = s.x + s.width, y1 = s.y + s.height;
    if (drag.corner % 2 === 0) x0 = clampX(s.x + dx); else x1 = clampX(s.x + s.width + dx);
    if (drag.corner < 2) y0 = clampY(s.y + dy); else y1 = clampY(s.y + s.height + dy);
    bb = { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.max(1, Math.abs(x1 - x0)), height: Math.max(1, Math.abs(y1 - y0)) };
  }
  drag.box.bbox = bb;
  draw();
});

window.addEventListener('mouseup', () => {
  if (!drag) return;
  const d = drag; drag = undefined;
  const b = d.box.bbox, s = d.start;
  if (b.x !== s.x || b.y !== s.y || b.width !== s.width || b.height !== s.height) setBox(d.box, b);
  else render();
});

// ---------- open sheet ----------
async function openSheetBytes(data?: string): Promise<void> {
  status.textContent = 'Detecting parts...';
  try {
    const r = await api('/api/sheet/open', { data, flags: { trimMouthFlicks: flagTrim.checked, cleanMouthInterior: flagClean.checked } });
    applySheet(r);
    const img = new Image();
    img.src = `/api/sheet.png?t=${Date.now()}`;
    await img.decode();
    sheetImg = img;
    view = 'sheet';
    message = '';
    status.textContent = '';
    render();
  } catch (e) {
    status.textContent = (e as Error).message;
  }
}

$('open-sheet').addEventListener('click', () => $<HTMLInputElement>('sheet-file').click());
$<HTMLInputElement>('sheet-file').addEventListener('change', (ev) => {
  const file = (ev.target as HTMLInputElement).files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => void openSheetBytes(String(reader.result).split(',')[1]);
  reader.readAsDataURL(file);
  (ev.target as HTMLInputElement).value = '';
});
// A flag change detects again on the sheet that is open. Edits made so far are dropped.
for (const f of [flagTrim, flagClean]) {
  f.addEventListener('change', () => {
    if (view !== 'sheet') return;
    if (edits.length && !confirm('Changing a flag detects the sheet again and drops your edits. Continue?')) { f.checked = !f.checked; return; }
    void openSheetBytes();
  });
}

// ---------- render ----------
function render(): void {
  if (view === 'parts') { renderPartsList(); renderPartPanel(); }
  else if (view === 'sheet') {
    list.replaceChildren(h('h2', {}, `Sheet boxes (${boxes.length})`), ...boxes.map((b) => h('div', {
      class: `row${selectedBoxes.has(b.id) ? ' selected' : ''}`,
      dataset: { testid: 'box-row', id: b.id },
      onclick: (ev: MouseEvent) => { if (ev.shiftKey) { selectedBoxes.has(b.id) ? selectedBoxes.delete(b.id) : selectedBoxes.add(b.id); } else selectedBoxes = new Set([b.id]); render(); },
    }, h('span', { class: 'name' }, `${b.id} (${b.label})`), h('span', { class: 'note' }, String(b.confidence)))));
    renderSheetPanel();
  } else {
    list.replaceChildren();
    panel.replaceChildren(h('p', { class: 'note' }, 'Open a sheet, or start fix-ui with a parts folder.'));
  }
  hint.textContent = view === 'empty' ? 'Nothing open' : view === 'parts' && !selectedPart ? 'Select a part in the list' : '';
  draw();
}

window.addEventListener('resize', draw);

async function init(): Promise<void> {
  const state = await api<{ view: string; hasSheet: boolean; needsOutDir: boolean }>('/api/state');
  needsOutDir = state.needsOutDir;
  try {
    if (state.view === 'sheet') await loadSheet();
    else if (state.view === 'parts') await loadParts();
    else render();
  } catch (e) {
    status.textContent = (e as Error).message;
  }
  document.body.dataset.ready = '1';
}
void init();
