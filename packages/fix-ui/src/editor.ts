// The part editor: toolbar, canvas interaction, tool options, selection actions and save.
// Pixel logic is in src/edit/ (no DOM). This file only connects it to the page.
import { $, api, h } from './dom.js';
import { measureEdges, type EdgeTouch } from './edit/edges.js';
import { DEFAULT_BRUSH, LIMITS, clamp, makeImg, pixelAt, type Brush, type Colour } from './edit/pixels.js';
import { encodePng } from './edit/png.js';
import type { SelectMode } from './edit/selection.js';
import { EditSession, type Snapshot } from './edit/session.js';
import { outlineEdges } from './edit/selection.js';
import { ZOOM, clampZoom, showGrid } from './edit/view.js';

type Tool = 'rect' | 'lasso' | 'wand' | 'paint' | 'erase' | 'bucket' | 'eyedropper';
const TOOLS: { tool: Tool; label: string; key: string }[] = [
  { tool: 'rect', label: 'Rect', key: 'R' }, { tool: 'lasso', label: 'Lasso', key: 'L' }, { tool: 'wand', label: 'Wand', key: 'W' },
  { tool: 'paint', label: 'Paint', key: 'B' }, { tool: 'erase', label: 'Erase', key: 'E' }, { tool: 'bucket', label: 'Bucket', key: 'G' },
  { tool: 'eyedropper', label: 'Eyedrop', key: 'I' },
];
/** Reference overlay opacity default. From the spec: 50 %. */
const REF_OPACITY_DEFAULT = 50;
const PAD = 16;

const canvas = $<HTMLCanvasElement>('canvas');
const ctx = canvas.getContext('2d')!;
const toolbar = $('toolbar');

interface Deps { onChange(): void; onSaved(parts: any[], pipeline: unknown): void; onSaving(saving: boolean): void; status(text: string): void }
let deps: Deps = { onChange() {}, onSaved() {}, onSaving() {}, status() {} };

// ---------- state ----------
const sessions = new Map<string, EditSession>();
let partId: string | undefined;
let session: EditSession | undefined;
let tool: Tool = 'paint';
let mirror = false;
let composed = false;
let brush: Brush = { ...DEFAULT_BRUSH };
let tolerance: number = LIMITS.tolerance.def;
/** Paint colour (chosen default: opaque black). */
let colour: Colour = [0, 0, 0, 255];
let zoom: number | 'fit' = 'fit';
let panX = 0, panY = 0;
let refOn = false, refOpacity = REF_OPACITY_DEFAULT;
let refImage: HTMLCanvasElement | undefined;
let refFor: string | undefined;
let edges: EdgeTouch | undefined;
let spaceDown = false;
/** The composed preview (preview.png of the last pipeline run) and the text shown in its place. */
let previewImg: HTMLImageElement | undefined;
let previewText = 'no composed preview yet';

const buf = document.createElement('canvas'); // the part pixels
const selBuf = document.createElement('canvas'); // the selection tint
let selPath: { mask: Uint8Array; path: Path2D } | undefined;

// ---------- geometry ----------
function view() {
  const img = session!.img;
  const fit = Math.min((canvas.width - 2 * PAD) / img.width, (canvas.height - 2 * PAD) / img.height);
  const scale = zoom === 'fit' ? fit : zoom / 100;
  return { scale, ox: Math.round((canvas.width - img.width * scale) / 2 + panX), oy: Math.round((canvas.height - img.height * scale) / 2 + panY) };
}
const percent = () => Math.round(view().scale * 100);

function imagePoint(ev: MouseEvent): { fx: number; fy: number; x: number; y: number } {
  const r = canvas.getBoundingClientRect();
  const { scale, ox, oy } = view();
  // The bitmap is stretched to the CSS size, which can be fractional: convert to bitmap pixels first.
  const fx = ((ev.clientX - r.left) * canvas.width / r.width - ox) / scale, fy = ((ev.clientY - r.top) * canvas.height / r.height - oy) / scale;
  return { fx, fy, x: Math.floor(fx), y: Math.floor(fy) };
}
const inside = (x: number, y: number) => !!session && x >= 0 && y >= 0 && x < session.img.width && y < session.img.height;

function setZoom(pct: number, anchor?: { sx: number; sy: number }): void {
  const before = view();
  const next = clampZoom(pct);
  const a = anchor ?? { sx: canvas.width / 2, sy: canvas.height / 2 };
  // Keep the image point under the anchor where it is.
  const ix = (a.sx - before.ox) / before.scale, iy = (a.sy - before.oy) / before.scale;
  zoom = next;
  const s = next / 100, img = session!.img;
  panX = a.sx - ix * s - (canvas.width - img.width * s) / 2;
  panY = a.sy - iy * s - (canvas.height - img.height * s) / 2;
  sync(); draw();
}

// ---------- drawing ----------
function refreshBuffers(): void {
  const { img } = session!;
  buf.width = img.width; buf.height = img.height;
  buf.getContext('2d')!.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0);
  selBuf.width = img.width; selBuf.height = img.height;
  const g = selBuf.getContext('2d')!;
  g.clearRect(0, 0, img.width, img.height);
  const m = session!.mask;
  if (m) {
    const d = new ImageData(img.width, img.height);
    for (let p = 0; p < m.length; p++) if (m[p]) d.data.set([30, 136, 229, 70], p * 4);
    g.putImageData(d, 0, 0);
    if (selPath?.mask !== m) {
      const path = new Path2D();
      for (const [x, y, horizontal] of outlineEdges(m, img.width, img.height)) { path.moveTo(x, y); path.lineTo(horizontal ? x + 1 : x, horizontal ? y : y + 1); }
      selPath = { mask: m, path };
    }
  } else selPath = undefined;
}

let live: { kind: 'rect'; x0: number; y0: number; x1: number; y1: number } | { kind: 'lasso'; pts: [number, number][] } | undefined;

function draw(): void {
  if (!session) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#cfd8dc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const { scale, ox, oy } = view();
  const { width: w, height: hgt } = session.img;
  const checker = 10;
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, w * scale, hgt * scale); ctx.clip();
  for (let j = 0; j * checker < hgt * scale; j++) for (let i = 0; i * checker < w * scale; i++) {
    ctx.fillStyle = (i + j) % 2 ? '#e0e0e0' : '#f8f8f8';
    ctx.fillRect(ox + i * checker, oy + j * checker, checker, checker);
  }
  ctx.restore();
  if (composed) {
    ctx.fillStyle = '#cfd8dc'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (previewImg) {
      const k = Math.min((canvas.width - 2 * PAD) / previewImg.naturalWidth, (canvas.height - 2 * PAD) / previewImg.naturalHeight);
      const pw = previewImg.naturalWidth * k, ph = previewImg.naturalHeight * k;
      const px = Math.round((canvas.width - pw) / 2), py = Math.round((canvas.height - ph) / 2);
      ctx.fillStyle = '#fff'; ctx.fillRect(px, py, pw, ph);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(previewImg, px, py, pw, ph);
      return;
    }
    ctx.fillStyle = '#37474f'; ctx.font = '15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(previewText, canvas.width / 2, canvas.height / 2);
    ctx.textAlign = 'start';
    return;
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(buf, ox, oy, w * scale, hgt * scale);
  if (refOn && refImage) {
    ctx.globalAlpha = refOpacity / 100;
    ctx.drawImage(refImage, ox, oy, w * scale, hgt * scale);
    ctx.globalAlpha = 1;
  }
  if (showGrid(percent())) {
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= w; x++) { ctx.moveTo(Math.round(ox + x * scale) + 0.5, oy); ctx.lineTo(Math.round(ox + x * scale) + 0.5, oy + hgt * scale); }
    for (let y = 0; y <= hgt; y++) { ctx.moveTo(ox, Math.round(oy + y * scale) + 0.5); ctx.lineTo(ox + w * scale, Math.round(oy + y * scale) + 0.5); }
    ctx.stroke();
  }
  if (session.mask) {
    ctx.drawImage(selBuf, ox, oy, w * scale, hgt * scale);
    if (selPath) {
      ctx.save();
      ctx.translate(ox, oy); ctx.scale(scale, scale);
      ctx.lineWidth = 1.5 / scale;
      ctx.setLineDash([]); ctx.strokeStyle = '#fff'; ctx.stroke(selPath.path);
      ctx.setLineDash([4 / scale, 4 / scale]); ctx.strokeStyle = '#000'; ctx.stroke(selPath.path);
      ctx.restore();
    }
  }
  if (live) {
    ctx.save();
    ctx.translate(ox, oy); ctx.scale(scale, scale);
    ctx.lineWidth = 1.5 / scale; ctx.strokeStyle = '#000'; ctx.setLineDash([4 / scale, 4 / scale]);
    if (live.kind === 'rect') {
      const x = Math.min(live.x0, live.x1), y = Math.min(live.y0, live.y1);
      ctx.strokeRect(x, y, Math.abs(live.x1 - live.x0) + 1, Math.abs(live.y1 - live.y0) + 1);
    } else if (live.pts.length > 1) {
      ctx.beginPath(); live.pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath(); ctx.stroke();
    }
    ctx.restore();
  }
  if (edges) {
    // Red bars just outside the image, along each run of opaque pixels on a touching edge.
    ctx.fillStyle = 'rgba(229, 57, 53, 0.95)';
    const t = 5;
    for (const sg of edges.segments) {
      const rx = ox + sg.a * scale, rw = (sg.b - sg.a + 1) * scale;
      if (sg.edge === 'top') ctx.fillRect(rx, oy - t, rw, t);
      else if (sg.edge === 'bottom') ctx.fillRect(rx, oy + hgt * scale, rw, t);
      else if (sg.edge === 'left') ctx.fillRect(ox - t, oy + sg.a * scale, t, rw);
      else ctx.fillRect(ox + w * scale, oy + sg.a * scale, t, rw);
    }
  }
}

/** Pixels or selection changed: redraw buffers, edge bars, controls. */
function changed(): void {
  if (!session) return;
  refreshBuffers();
  edges = measureEdges(session.img);
  sync();
  draw();
  deps.onChange();
}

// ---------- pointer ----------
type Drag =
  | { kind: 'stroke'; base: Snapshot; pts: [number, number][] }
  | { kind: 'rect'; x0: number; y0: number; mode: SelectMode }
  | { kind: 'lasso'; mode: SelectMode }
  | { kind: 'move'; base: Snapshot; fx: number; fy: number; dx: number; dy: number; wandAt?: { x: number; y: number } }
  | { kind: 'pan'; sx: number; sy: number; px: number; py: number };
let drag: Drag | undefined;

const modeOf = (ev: MouseEvent): SelectMode => (ev.altKey ? 'subtract' : ev.shiftKey ? 'add' : 'replace');

canvas.addEventListener('mousedown', (ev) => {
  if (!session || composed || ev.button !== 0) return;
  (document.activeElement as HTMLElement | null)?.blur?.();
  if (spaceDown) { drag = { kind: 'pan', sx: ev.clientX, sy: ev.clientY, px: panX, py: panY }; return; }
  const p = imagePoint(ev);
  const mode = modeOf(ev);
  if (tool === 'paint' || tool === 'erase') {
    if (!inside(p.x, p.y)) return;
    drag = { kind: 'stroke', base: session.snapshot(), pts: [[p.x, p.y]] };
    stroke();
  } else if (tool === 'bucket') {
    if (inside(p.x, p.y) && session.bucket(p.x, p.y, tolerance, colour, mirror)) changed();
  } else if (tool === 'eyedropper') {
    if (inside(p.x, p.y)) { colour = pixelAt(session.img, p.x, p.y); sync(); }
  } else {
    const onSelection = mode === 'replace' && inside(p.x, p.y) && !!session.mask?.[p.y * session.img.width + p.x];
    if (onSelection) drag = { kind: 'move', base: session.snapshot(), fx: p.fx, fy: p.fy, dx: 0, dy: 0, wandAt: tool === 'wand' ? { x: p.x, y: p.y } : undefined };
    else if (tool === 'rect') { drag = { kind: 'rect', x0: p.x, y0: p.y, mode }; live = { kind: 'rect', x0: p.x, y0: p.y, x1: p.x, y1: p.y }; }
    else if (tool === 'lasso') { drag = { kind: 'lasso', mode }; live = { kind: 'lasso', pts: [[p.fx, p.fy]] }; }
    else if (inside(p.x, p.y)) { session.selectWand(p.x, p.y, tolerance, mode); changed(); }
  }
});

function stroke(): void {
  if (drag?.kind !== 'stroke' || !session) return;
  session.strokePreview(drag.base, drag.pts, tool === 'erase' ? 'erase' : 'paint', brush, colour, mirror);
  refreshBuffers();
  draw();
}

window.addEventListener('mousemove', (ev) => {
  if (!drag || !session) return;
  if (drag.kind === 'pan') {
    const r = canvas.getBoundingClientRect();
    panX = drag.px + (ev.clientX - drag.sx) * canvas.width / r.width; panY = drag.py + (ev.clientY - drag.sy) * canvas.height / r.height;
    draw(); return;
  }
  const p = imagePoint(ev);
  if (drag.kind === 'stroke') {
    const last = drag.pts[drag.pts.length - 1];
    const x = clamp(p.x, 0, session.img.width - 1), y = clamp(p.y, 0, session.img.height - 1);
    if (x !== last[0] || y !== last[1]) { drag.pts.push([x, y]); stroke(); }
  } else if (drag.kind === 'rect' && live?.kind === 'rect') { live.x1 = clamp(p.x, 0, session.img.width - 1); live.y1 = clamp(p.y, 0, session.img.height - 1); draw(); }
  else if (drag.kind === 'lasso' && live?.kind === 'lasso') { live.pts.push([p.fx, p.fy]); draw(); }
  else if (drag.kind === 'move') {
    drag.dx = Math.round(p.fx - drag.fx); drag.dy = Math.round(p.fy - drag.fy);
    session.movePreview(drag.base, drag.dx, drag.dy);
    refreshBuffers(); draw();
  }
});

window.addEventListener('mouseup', (ev) => {
  if (!drag || !session) return;
  const d = drag; drag = undefined;
  if (d.kind === 'stroke') { session.commit('stroke'); changed(); }
  else if (d.kind === 'rect' && live?.kind === 'rect') {
    const l = live; live = undefined;
    if (l.x0 === l.x1 && l.y0 === l.y1) session.clearSelection(); else session.selectRect(l.x0, l.y0, l.x1, l.y1, d.mode);
    changed();
  } else if (d.kind === 'lasso' && live?.kind === 'lasso') {
    const pts = live.pts; live = undefined;
    session.selectLasso(pts, d.mode);
    changed();
  } else if (d.kind === 'move') {
    if (d.dx === 0 && d.dy === 0 && d.wandAt) { session.restore(d.base); session.selectWand(d.wandAt.x, d.wandAt.y, tolerance, 'replace'); }
    else session.commit('move');
    changed();
  }
});

canvas.addEventListener('wheel', (ev) => {
  if (!session || composed) return;
  ev.preventDefault();
  const r = canvas.getBoundingClientRect();
  setZoom(percent() * (ev.deltaY < 0 ? 1.25 : 0.8), { sx: (ev.clientX - r.left) * canvas.width / r.width, sy: (ev.clientY - r.top) * canvas.height / r.height });
}, { passive: false });

// ---------- keyboard ----------
/** True when the key goes into a text or number field or a list. Colour and button inputs do not take typed keys. */
const typing = (t: EventTarget | null) => (t instanceof HTMLInputElement && ['text', 'number', 'search', 'url', 'email', 'password', 'tel'].includes(t.type)) || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

window.addEventListener('keydown', (ev) => {
  if (!session || typing(ev.target)) return;
  const ctrl = ev.ctrlKey || ev.metaKey;
  const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (key === ' ') { spaceDown = true; canvas.style.cursor = 'grab'; ev.preventDefault(); return; }
  let did = true;
  if (ctrl && key === 'z') { if (ev.shiftKey) doRedo(); else doUndo(); }
  else if (ctrl && key === 'c') session.copy();
  else if (ctrl && key === 'v') { if (session.paste()) changed(); }
  else if (ctrl || ev.altKey) did = false;
  else if (key === 'Delete') { if (session.delete()) changed(); }
  else if (key === 'Escape') { session.clearSelection(); live = undefined; changed(); }
  else if (key === '[') setBrushSize(brush.size - (brush.size > 8 ? 4 : 1));
  else if (key === ']') setBrushSize(brush.size + (brush.size >= 8 ? 4 : 1));
  else if (key.startsWith('Arrow')) {
    const n = ev.shiftKey ? 10 : 1;
    const [dx, dy] = key === 'ArrowLeft' ? [-n, 0] : key === 'ArrowRight' ? [n, 0] : key === 'ArrowUp' ? [0, -n] : [0, n];
    if (session.moveBy(dx, dy, true)) changed();
  } else if (key === 'm') { mirror = !mirror; sync(); }
  else if (key === 'v') { composed = !composed; sync(); draw(); }
  else {
    const t = TOOLS.find((x) => x.key.toLowerCase() === key);
    if (t) setTool(t.tool); else did = false;
  }
  if (did) ev.preventDefault();
});
window.addEventListener('keyup', (ev) => { if (ev.key === ' ') { spaceDown = false; canvas.style.cursor = ''; } });

function setTool(t: Tool): void { tool = t; sync(); }
function setBrushSize(n: number): void { brush.size = clamp(Math.round(n), LIMITS.size.min, LIMITS.size.max); sync(); }
function doUndo(): void { if (session?.undo()) changed(); }
function doRedo(): void { if (session?.redo()) changed(); }

// ---------- controls ----------
const hex = (c: Colour) => '#' + c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');
const toolButtons = new Map<string, HTMLButtonElement>();
const flagButtons = new Map<string, HTMLButtonElement>();
const inputs = new Map<string, HTMLInputElement>();

function button(label: string, testid: string, onclick: () => void, title = ''): HTMLButtonElement {
  // mousedown does not take focus, so Space and the arrow keys keep going to the canvas.
  return h('button', { type: 'button', title, dataset: { testid }, onclick, onmousedown: (e: Event) => e.preventDefault() }, label);
}

function numberOpt(label: string, testid: string, min: number, max: number, get: () => number, set: (v: number) => void): HTMLElement {
  const input = h('input', { type: 'number', min: String(min), max: String(max), step: 1, dataset: { testid } });
  input.addEventListener('change', () => { set(clamp(Math.round(Number(input.value) || get()), min, max)); sync(); draw(); });
  inputs.set(testid, input);
  return h('label', { class: 'field' }, h('span', {}, label), input, h('span', { class: 'note' }, `${min}-${max}`));
}

function buildControls(): HTMLElement {
  for (const t of TOOLS) {
    const b = button(`${t.label} ${t.key}`, `tool-${t.tool}`, () => setTool(t.tool), `${t.label} (${t.key})`);
    toolButtons.set(t.tool, b);
    toolbar.append(b);
  }
  const flag = (name: string, label: string, onclick: () => void, title: string) => { const b = button(label, ['mirror', 'view', 'ref'].includes(name) ? `toggle-${name}` : name, onclick, title); flagButtons.set(name, b); toolbar.append(b); };
  flag('mirror', 'Mirror M', () => { mirror = !mirror; sync(); }, 'Mirror across the vertical centre axis (M)');
  flag('view', 'View V', () => { composed = !composed; sync(); draw(); }, 'Part or composed preview (V)');
  flag('ref', 'Reference', () => { refOn = !refOn; if (refOn) void loadRef(); sync(); draw(); }, 'Reference overlay');
  flag('undo', 'Undo', doUndo, 'Undo (Ctrl+Z)');
  flag('redo', 'Redo', doRedo, 'Redo (Ctrl+Shift+Z)');
  flag('save', 'Save', () => void save(), 'Save the part');

  const colourInput = h('input', { type: 'color', value: hex(colour), dataset: { testid: 'opt-colour' } });
  colourInput.addEventListener('input', () => { const v = colourInput.value; colour = [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16), 255]; sync(); });
  inputs.set('opt-colour', colourInput);
  const zoomInput = h('input', { type: 'number', min: String(ZOOM.min), max: String(ZOOM.max), step: 25, dataset: { testid: 'opt-zoom' } });
  zoomInput.addEventListener('change', () => setZoom(Number(zoomInput.value) || percent()));
  inputs.set('opt-zoom', zoomInput);
  const refInput = h('input', { type: 'number', min: '0', max: '100', step: 5, dataset: { testid: 'opt-ref-opacity' } });
  refInput.addEventListener('change', () => { refOpacity = clamp(Math.round(Number(refInput.value) || 0), 0, 100); sync(); draw(); });
  inputs.set('opt-ref-opacity', refInput);

  const scaleInput = h('input', { type: 'number', min: '1', max: '800', step: 1, value: '200', dataset: { testid: 'sel-scale-pct' } });
  const rotateInput = h('input', { type: 'number', step: 1, value: '90', dataset: { testid: 'sel-rotate-deg' } });
  const act = (fn: () => boolean) => () => { if (fn()) changed(); };
  return h('div', { class: 'tools', dataset: { testid: 'tools-panel' } },
    h('h2', {}, 'Edit tools'),
    h('p', { class: 'note', dataset: { testid: 'tool-status' } }),
    numberOpt('size', 'opt-size', LIMITS.size.min, LIMITS.size.max, () => brush.size, (v) => { brush.size = v; }),
    numberOpt('hardness', 'opt-hardness', LIMITS.hardness.min, LIMITS.hardness.max, () => brush.hardness, (v) => { brush.hardness = v; }),
    numberOpt('opacity', 'opt-opacity', LIMITS.opacity.min, LIMITS.opacity.max, () => brush.opacity, (v) => { brush.opacity = v; }),
    numberOpt('tolerance', 'opt-tolerance', LIMITS.tolerance.min, LIMITS.tolerance.max, () => tolerance, (v) => { tolerance = v; }),
    h('label', { class: 'field' }, h('span', {}, 'colour'), colourInput, h('span', { class: 'note', dataset: { testid: 'colour-rgba' } })),
    h('label', { class: 'field' }, h('span', {}, 'zoom %'), zoomInput, button('Fit', 'zoom-fit', () => { zoom = 'fit'; panX = 0; panY = 0; sync(); draw(); }, 'Fit to panel')),
    h('label', { class: 'field' }, h('span', {}, 'ref %'), refInput, h('span', { class: 'note' }, '0-100')),
    h('h2', {}, 'Selection'),
    h('p', { class: 'note', dataset: { testid: 'sel-count' } }),
    h('div', { class: 'actions' },
      button('Flip H', 'sel-fliph', act(() => session!.flip('h'))), button('Flip V', 'sel-flipv', act(() => session!.flip('v'))),
      button('Copy', 'sel-copy', () => void session?.copy()), button('Paste', 'sel-paste', act(() => session!.paste())),
      button('Delete', 'sel-delete', act(() => session!.delete())), button('Fill', 'sel-fill', act(() => session!.fill(colour)))),
    h('label', { class: 'field' }, h('span', {}, 'scale %'), scaleInput, button('Scale', 'sel-scale', act(() => session!.scale(clamp(Math.round(Number(scaleInput.value) || 100), 1, 800))))),
    h('label', { class: 'field' }, h('span', {}, 'rotate'), rotateInput, button('Rotate', 'sel-rotate', act(() => session!.rotate(Math.round(Number(rotateInput.value) || 0))))),
    h('p', { class: 'note' }, 'With nothing selected, these act on the whole part. Arrow keys move by 1 px, Shift by 10 px.'),
  );
}
const controls = buildControls();

/** Writes the state into the buttons and inputs. */
function sync(): void {
  for (const [t, b] of toolButtons) b.classList.toggle('on', t === tool);
  flagButtons.get('mirror')!.classList.toggle('on', mirror);
  flagButtons.get('view')!.classList.toggle('on', composed);
  flagButtons.get('ref')!.classList.toggle('on', refOn);
  flagButtons.get('undo')!.disabled = !session || session.undoSteps === 0;
  flagButtons.get('redo')!.disabled = !session || session.redoSteps === 0;
  flagButtons.get('save')!.disabled = !session?.dirty;
  const set = (id: string, v: string) => { const i = inputs.get(id)!; if (document.activeElement !== i) i.value = v; };
  set('opt-size', String(brush.size)); set('opt-hardness', String(brush.hardness)); set('opt-opacity', String(brush.opacity));
  set('opt-tolerance', String(tolerance)); set('opt-ref-opacity', String(refOpacity)); set('opt-colour', hex(colour));
  if (session) set('opt-zoom', String(percent()));
  const q = (id: string) => controls.querySelector<HTMLElement>(`[data-testid=${id}]`)!;
  q('colour-rgba').textContent = `rgba(${colour.join(', ')})`;
  const n = session?.mask ? session.mask.reduce((a, v) => a + (v ? 1 : 0), 0) : 0;
  q('sel-count').textContent = n ? `${n} px selected` : 'Nothing selected';
  q('tool-status').textContent = `${composed ? 'Composed view' : 'Part view'}. Mirror ${mirror ? 'on' : 'off'}. Zoom ${session ? percent() : 100} %${session && showGrid(percent()) ? ' (grid)' : ''}.`;
}

// ---------- reference overlay ----------
async function loadRef(): Promise<void> {
  if (!partId || !session || refFor === partId) return;
  const id = partId, s = session;
  const c = document.createElement('canvas');
  c.width = s.img.width; c.height = s.img.height;
  const g = c.getContext('2d')!;
  const res = await fetch(`/api/part/${encodeURIComponent(id)}.orig.png`);
  if (res.ok) {
    const img = new Image();
    img.src = URL.createObjectURL(await res.blob());
    await img.decode();
    g.drawImage(img, 0, 0);
  } else {
    g.putImageData(new ImageData(new Uint8ClampedArray(s.initial.data), s.initial.width, s.initial.height), 0, 0);
  }
  if (partId !== id) return;
  refImage = c; refFor = id;
  draw();
}

// ---------- save ----------
function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function save(): Promise<void> {
  if (!session || !partId) return;
  const id = partId, s = session;
  deps.onSaving(true);
  try {
    const r = await api<{ parts: any[]; pipeline: unknown }>(`/api/part/${encodeURIComponent(id)}/save`, { data: b64(await encodePng(s.img)) });
    s.markSaved();
    refFor = undefined; if (refOn) void loadRef();
    deps.status(`Saved ${id}`);
    deps.onSaving(false);
    deps.onSaved(r.parts, r.pipeline);
  } catch (e) { deps.onSaving(false); deps.status((e as Error).message); }
  sync();
}

// ---------- public ----------
export const editor = {
  init(d: Deps): void { deps = d; toolbar.hidden = true; },
  get active(): boolean { return !!session; },
  /** Edge-touch runs of the pixels on screen, or undefined. */
  get edges(): EdgeTouch | undefined { return edges; },
  /** The options, selection actions and zoom controls. Append to the side panel. */
  get panel(): HTMLElement { return controls; },
  isDirty: (id: string): boolean => !!sessions.get(id)?.dirty,
  /** Forgets the edits of a part, so the next load reads the file again. Used after Accept rewrote the file. */
  discard(id: string): void { sessions.delete(id); },
  async load(id: string): Promise<void> {
    let s = sessions.get(id);
    if (!s) {
      const res = await fetch(`/api/part/${encodeURIComponent(id)}/rgba`);
      if (!res.ok) throw new Error((await res.json()).error ?? res.statusText);
      const w = Number(res.headers.get('x-width')), hgt = Number(res.headers.get('x-height'));
      s = new EditSession(makeImg(w, hgt, new Uint8ClampedArray(await res.arrayBuffer())));
      sessions.set(id, s);
    }
    session = s; partId = id;
    zoom = 'fit'; panX = 0; panY = 0; live = undefined; drag = undefined;
    refFor = undefined; refImage = undefined;
    toolbar.hidden = false;
    changed();
    if (refOn) void loadRef();
  },
  /** Forget every edit session (a new folder was opened) and leave the part view. */
  reset(): void { sessions.clear(); this.leave(); },
  leave(): void { session = undefined; partId = undefined; edges = undefined; toolbar.hidden = true; },
  draw,
  /** Sets the composed preview image (undefined for none) and the text the composed view shows when there is no image. */
  setPreview(img: HTMLImageElement | undefined, text: string): void { previewImg = img; previewText = text; if (composed) draw(); },
};

// Test hook. Reads the editor state and the exact pixels. It changes nothing.
(window as unknown as { __fixui: unknown }).__fixui = {
  pixels: (): string => (session ? b64(new Uint8Array(session.img.data)) : ''),
  state: () => ({
    part: partId ?? null, tool, mirror, composed, preview: !!previewImg, zoom: session ? percent() : 100, grid: !!session && showGrid(percent()), colour: [...colour],
    brush: { ...brush }, tolerance, refOn, refOpacity, selected: session?.mask ? session.mask.reduce((a, v) => a + (v ? 1 : 0), 0) : 0,
    undoSteps: session?.undoSteps ?? 0, redoSteps: session?.redoSteps ?? 0, dirty: !!session?.dirty, panX, panY,
    size: session ? [session.img.width, session.img.height] : null,
  }),
  /** Page position (CSS px) of the centre of image pixel (x, y), so tests can click on it. */
  screenOf: (x: number, y: number) => { const r = canvas.getBoundingClientRect(); const v = view(); return { x: r.left + (v.ox + (x + 0.5) * v.scale) * r.width / canvas.width, y: r.top + (v.oy + (y + 0.5) * v.scale) * r.height / canvas.height }; },
};
