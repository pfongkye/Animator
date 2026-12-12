import type { Label } from '../labels.js';
import { DEFAULT_RULES, type RuleCode, type Rules } from './rules.js';

/** RGBA pixels of one part crop. */
export interface PartImage {
  rgba: Uint8Array;
  width: number;
  height: number;
}

export interface CheckablePart extends PartImage {
  id: string;
  label: Label;
  /** The eye white this iris sits in. Without it, iris-centred is skipped. */
  eyewhite?: PartImage;
}

export interface Failure {
  rule: RuleCode;
  message: string;
  measured: number;
  limit: number;
}

export interface PartCheck {
  id: string;
  label: Label;
  passed: boolean;
  failures: Failure[];
  /** Set by `parts fix` on a part that still fails. Step 5 redraws it. */
  needsRegeneration?: boolean;
}

const round = (v: number) => Math.round(v * 10) / 10;

function failure(id: string, rule: RuleCode, measured: number, limit: number, unit: string): Failure {
  const m = round(measured);
  return { rule, message: `${id}: ${rule}: ${m} ${unit} measured, limit ${limit}`, measured: m, limit };
}

interface Analysis {
  opaque: Uint8Array;
  fill: Uint8Array; // opaque and not outline
  main: Uint8Array; // largest 4-connected fill component
  core: Uint8Array; // main pixels at least coreDepth from a non-fill pixel
}

function analyse(img: PartImage, rules: Rules): Analysis {
  const { rgba, width: W, height: H } = img;
  const n = W * H;
  const opaque = new Uint8Array(n), fill = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (rgba[i * 4 + 3] < rules.opaqueAlpha) continue;
    opaque[i] = 1;
    const lum = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    if (lum >= rules.outlineLuminance) fill[i] = 1;
  }
  // Largest 4-connected fill component.
  const seen = new Uint8Array(n);
  let best: number[] = [];
  for (let s = 0; s < n; s++) {
    if (!fill[s] || seen[s]) continue;
    const comp: number[] = [];
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      comp.push(c);
      const x = c % W, y = (c / W) | 0;
      if (x > 0 && fill[c - 1] && !seen[c - 1]) { seen[c - 1] = 1; stack.push(c - 1); }
      if (x < W - 1 && fill[c + 1] && !seen[c + 1]) { seen[c + 1] = 1; stack.push(c + 1); }
      if (y > 0 && fill[c - W] && !seen[c - W]) { seen[c - W] = 1; stack.push(c - W); }
      if (y < H - 1 && fill[c + W] && !seen[c + W]) { seen[c + W] = 1; stack.push(c + W); }
    }
    if (comp.length > best.length) best = comp;
  }
  const main = new Uint8Array(n);
  for (const i of best) main[i] = 1;
  // Chebyshev distance to the nearest non-main pixel, two passes. The image border counts as non-main.
  const INF = 1 << 20;
  const d = new Int32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!main[i]) { d[i] = 0; continue; }
    if (x === 0 || y === 0) { d[i] = 1; continue; }
    d[i] = 1 + Math.min(d[i - 1], d[i - W], d[i - W - 1], x < W - 1 ? d[i - W + 1] : 0);
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x;
    if (!main[i]) continue;
    if (x === W - 1 || y === H - 1) { d[i] = Math.min(d[i], 1); continue; }
    d[i] = Math.min(d[i], 1 + Math.min(d[i + 1], d[i + W], d[i + W + 1], x > 0 ? d[i + W - 1] : INF));
  }
  const core = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (main[i] && d[i] >= rules.coreDepth) core[i] = 1;
  return { opaque, fill, main, core };
}

/** Core pixels of the main fill that a flood fill from the image border reaches without crossing an outline pixel. */
function leakedPixels(img: PartImage, a: Analysis): number {
  const { width: W, height: H } = img;
  const reached = new Uint8Array(W * H);
  const stack: number[] = [];
  const open = (i: number) => !a.opaque[i] || a.fill[i] === 1; // transparent or fill; outline pixels block
  const push = (i: number) => { if (!reached[i] && open(i)) { reached[i] = 1; stack.push(i); } };
  // Seeds are the transparent pixels on the image border.
  for (let x = 0; x < W; x++) { if (!a.opaque[x]) push(x); if (!a.opaque[(H - 1) * W + x]) push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { if (!a.opaque[y * W]) push(y * W); if (!a.opaque[y * W + W - 1]) push(y * W + W - 1); }
  let leaked = 0;
  while (stack.length) {
    const c = stack.pop()!;
    if (a.core[c]) leaked++;
    const x = c % W, y = (c / W) | 0;
    if (x > 0) push(c - 1);
    if (x < W - 1) push(c + 1);
    if (y > 0) push(c - W);
    if (y < H - 1) push(c + W);
  }
  return leaked;
}

function greenDeviation(img: PartImage, a: Analysis, rules: Rules): number {
  let worst = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    if (!a.core[i]) continue;
    for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(img.rgba[i * 4 + k] - rules.mouthGreen[k]));
  }
  return worst;
}

/** Largest overhang of opaque pixels past the main fill at the left or right end, in percent of the fill width. */
function cornerOverhang(img: PartImage, a: Analysis): number {
  const { width: W, height: H } = img;
  let fx0 = W, fx1 = -1, ox0 = W, ox1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (a.main[i]) { fx0 = Math.min(fx0, x); fx1 = Math.max(fx1, x); }
    if (a.opaque[i]) { ox0 = Math.min(ox0, x); ox1 = Math.max(ox1, x); }
  }
  if (fx1 < 0) return 0;
  return (Math.max(fx0 - ox0, ox1 - fx1, 0) / (fx1 - fx0 + 1)) * 100;
}

function edgePixels(img: PartImage, rules: Rules): number {
  const { rgba, width: W, height: H } = img;
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x !== 0 && y !== 0 && x !== W - 1 && y !== H - 1) continue;
    if (rgba[(y * W + x) * 4 + 3] >= rules.opaqueAlpha) n++;
  }
  return n;
}

/**
 * Pixels within `band` px (Chebyshev) of a non-opaque pixel or of the crop edge.
 * A pixel counts when its alpha is above 0. Used by despill and interior-no-outline.
 */
export function edgeBandMask(img: PartImage, band: number, rules: Rules = DEFAULT_RULES): Uint8Array {
  const { rgba, width: W, height: H } = img;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && rgba[(y * W + x) * 4 + 3] >= rules.opaqueAlpha;
  const row = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let hit = 0;
    for (let d = -band; d <= band && !hit; d++) if (!solid(x + d, y)) hit = 1;
    row[y * W + x] = hit;
  }
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (rgba[(y * W + x) * 4 + 3] === 0) continue;
    let hit = 0;
    for (let d = -band; d <= band && !hit; d++) {
      const ny = y + d;
      if (ny < 0 || ny >= H || row[ny * W + x]) hit = 1;
    }
    out[y * W + x] = hit;
  }
  return out;
}

/** Share of the opaque pixels in the edge band whose luminance is under interiorOutlineLuminance, in percent. */
function interiorOutline(img: PartImage, rules: Rules): number {
  const band = edgeBandMask(img, rules.edgeBand, rules);
  let opaque = 0, dark = 0;
  for (let i = 0; i < img.width * img.height; i++) {
    if (!band[i] || img.rgba[i * 4 + 3] < rules.opaqueAlpha) continue;
    opaque++;
    if (0.299 * img.rgba[i * 4] + 0.587 * img.rgba[i * 4 + 1] + 0.114 * img.rgba[i * 4 + 2] < rules.interiorOutlineLuminance) dark++;
  }
  return opaque === 0 ? 0 : (dark / opaque) * 100;
}

/** Measured value of one rule on one part, whether or not it fails. Zero for rules that need other parts. */
export function measureRule(part: CheckablePart, rule: RuleCode, rules: Rules = DEFAULT_RULES): number {
  switch (rule) {
    case 'mouth-corners': return round(cornerOverhang(part, analyse(part, rules)));
    case 'interior-no-outline': return round(interiorOutline(part, rules));
    case 'edge-touch': return edgePixels(part, rules);
    case 'outline-closed': return leakedPixels(part, analyse(part, rules));
    case 'mouth-green-flat': return greenDeviation(part, analyse(part, rules), rules);
    case 'iris-centred': return part.eyewhite ? round(irisOffset(part, part.eyewhite, rules)) : 0;
  }
}

// Alpha-weighted centroid offset from the crop centre, and the opaque width.
function centroid(img: PartImage, rules: Rules): { dx: number; dy: number; width: number } {
  const { rgba, width: W, height: H } = img;
  let sx = 0, sy = 0, s = 0, x0 = W, x1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const al = rgba[(y * W + x) * 4 + 3];
    if (al === 0) continue;
    sx += al * x; sy += al * y; s += al;
    if (al >= rules.opaqueAlpha) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  }
  if (s === 0) return { dx: 0, dy: 0, width: 0 };
  return { dx: sx / s - (W - 1) / 2, dy: sy / s - (H - 1) / 2, width: x1 - x0 + 1 };
}

/**
 * Offset of the iris centroid from the eye-white centroid, in percent of the eye-white width.
 * Both crops are laid on a common frame by their centres, which is how the layer composer places them.
 */
function irisOffset(iris: PartImage, eye: PartImage, rules: Rules): number {
  const i = centroid(iris, rules), e = centroid(eye, rules);
  if (e.width === 0) return 0;
  return (Math.hypot(i.dx - e.dx, i.dy - e.dy) / e.width) * 100;
}

/** Checks one part against the rules that apply to its label. */
export function checkPart(part: CheckablePart, rules: Rules = DEFAULT_RULES): PartCheck {
  const failures: Failure[] = [];
  const applies = (r: RuleCode) => rules.applies[r].includes(part.label);
  const needsFill = applies('outline-closed') || applies('mouth-green-flat') || applies('mouth-corners');
  const a = needsFill ? analyse(part, rules) : undefined;

  if (a && applies('outline-closed')) {
    const leaked = leakedPixels(part, a);
    if (leaked > rules.maxLeakedPixels) failures.push(failure(part.id, 'outline-closed', leaked, rules.maxLeakedPixels, 'inner pixels reached from outside'));
  }
  if (a && applies('mouth-green-flat')) {
    const dev = greenDeviation(part, a, rules);
    if (dev > rules.mouthGreenTolerance) failures.push(failure(part.id, 'mouth-green-flat', dev, rules.mouthGreenTolerance, 'per channel'));
  }
  if (a && applies('mouth-corners')) {
    const over = cornerOverhang(part, a);
    if (over > rules.mouthCornerOverhangPercent) failures.push(failure(part.id, 'mouth-corners', over, rules.mouthCornerOverhangPercent, '% of mouth width past a corner'));
  }
  if (applies('edge-touch')) {
    const n = edgePixels(part, rules);
    if (n > rules.maxEdgePixels) failures.push(failure(part.id, 'edge-touch', n, rules.maxEdgePixels, 'opaque pixels on the image edge'));
  }
  if (applies('iris-centred') && part.eyewhite) {
    const off = irisOffset(part, part.eyewhite, rules);
    if (off > rules.irisOffsetPercent) failures.push(failure(part.id, 'iris-centred', off, rules.irisOffsetPercent, '% of eye-white width off centre'));
  }
  if (applies('interior-no-outline')) {
    const pct = interiorOutline(part, rules);
    if (pct > rules.interiorOutlinePercent) failures.push(failure(part.id, 'interior-no-outline', pct, rules.interiorOutlinePercent, '% of edge-band pixels dark'));
  }
  return { id: part.id, label: part.label, passed: failures.length === 0, failures };
}
