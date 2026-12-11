// Cut chars/fox-parts-v2/sheet.png (PNG of assets/image_fa0f2925.jpg, magenta-keyed parts sheet) into transparent part PNGs.
// Run from the lab root: node chars/fox-parts-v2/cut-parts.mjs [--outDir chars/fox-parts-v2/parts]
// Resolves sharp and pngjs from the lab's node_modules.
import sharp from 'sharp';
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';

const SRC = process.env.SHEET ?? 'chars/fox-parts-v2/sheet.png';
const outDir = process.argv.includes('--outDir') ? process.argv[process.argv.indexOf('--outDir') + 1] : 'chars/fox-parts-v2/parts';
fs.mkdirSync(outDir, { recursive: true });

// Search boxes [x0, y0, x1, y1] (generous, each holds one part; mouth includes the detached lower lip arc).
const BOXES = {
  face: [10, 10, 440, 440],
  hair_front: [480, 45, 665, 185],
  eyewhite: [455, 220, 660, 370],
  iris: [725, 230, 860, 365],
  brow: [90, 465, 300, 550],
  nose: [455, 455, 570, 565],
  mouth_keyed: [645, 440, 930, 615],
  mouth_interior: [40, 600, 325, 730],
  body: [200, 695, 825, 1024],
};
// Not a layer: the closed-mouth reference at about x395-630 y615-680 is style reference only.

const { data, info } = await sharp(SRC).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;

// Per-pixel alpha from distance to magenta; JPEG noise sits below LO, real art above HI.
const LO = 60, HI = 200;
function alphaAt(i) {
  const r = data[i], g = data[i + 1], b = data[i + 2];
  const d = Math.hypot(255 - r, g, 255 - b);
  return Math.max(0, Math.min(1, (d - LO) / (HI - LO)));
}

// True when a transparent (background) pixel lies within BAND px: only that edge band is despilled,
// so interior pinks and purples (the tongue) keep their colour.
const BAND = 3;
function nearBg(x, y) {
  for (let dy = -BAND; dy <= BAND; dy++) for (let dx = -BAND; dx <= BAND; dx++) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) return true;
    if (alphaAt((ny * W + nx) * 3) < 0.5) return true;
  }
  return false;
}

function cutBox(box, { despill = true } = {}) {
  const [x0, y0, x1, y1] = box, w = x1 - x0, h = y1 - y0;
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((y + y0) * W + x + x0) * 3, o = (y * w + x) * 4;
    const a = alphaAt(i);
    let r = data[i], g = data[i + 1], b = data[i + 2];
    if (despill && a > 0 && a < 1) {
      // unmix the magenta share from edge pixels
      r = (r - (1 - a) * 255) / a; b = (b - (1 - a) * 255) / a; g = g / a;
    }
    if (despill && nearBg(x + x0, y + y0)) { const s = Math.min(r, b) - g; if (s > 0) { r -= s; b -= s; } } // remove residual magenta share
    rgba[o] = Math.max(0, Math.min(255, r)); rgba[o + 1] = Math.max(0, Math.min(255, g));
    rgba[o + 2] = Math.max(0, Math.min(255, b)); rgba[o + 3] = Math.round(a * 255);
  }
  return { rgba, w, h, x0, y0 };
}

// Drop connected components smaller than minPx (JPEG specks) and keep the rest.
function dropSpecks(p, minPx = 40) {
  const { rgba, w, h } = p, seen = new Uint8Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || rgba[s * 4 + 3] < 128) continue;
    const stack = [s], comp = []; seen[s] = 1;
    while (stack.length) {
      const c = stack.pop(); comp.push(c);
      const cx = c % w, cy = (c / w) | 0;
      for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (!seen[n] && rgba[n * 4 + 3] >= 128) { seen[n] = 1; stack.push(n); }
      }
    }
    if (comp.length < minPx) for (const c of comp) rgba[c * 4 + 3] = 0;
  }
}

function trimBox(p) {
  const { rgba, w, h } = p; let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] > 8) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return [x0, y0, x1 + 1, y1 + 1];
}

async function save(name, p, pad = 2) {
  const [tx0, ty0, tx1, ty1] = trimBox(p);
  const cx0 = Math.max(0, tx0 - pad), cy0 = Math.max(0, ty0 - pad), cx1 = Math.min(p.w, tx1 + pad), cy1 = Math.min(p.h, ty1 + pad);
  const w = cx1 - cx0, h = cy1 - cy0, png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = ((y + cy0) * p.w + x + cx0) * 4, o = (y * w + x) * 4;
    for (let k = 0; k < 4; k++) png.data[o + k] = p.rgba[s + k];
  }
  fs.writeFileSync(path.join(outDir, `${name}.png`), PNG.sync.write(png));
  return { x: p.x0 + cx0, y: p.y0 + cy0, w, h };
}

// Manual fix 1: trim the hook flicks that run past the open mouth's corners. In the top 40 px of the
// part, clear a strip FLICK_W px wide at each end (the hook's outer arm) and the band above the
// smile line (y < FLICK_TOP) within FLICK_ARM px of each end (the arm that rises from the corner).
// Offsets are relative to the part box, so the corners and the closed outline stay intact.
const FLICK_W = Number(process.env.FLICK_W ?? 14), FLICK_ARM = Number(process.env.FLICK_ARM ?? 32), FLICK_TOP = Number(process.env.FLICK_TOP ?? 14);
function trimFlicks(p) {
  let x0 = p.w, x1 = 0, top = p.h; // content extent over the first 40 content rows
  for (let y = 0; y < p.h && y < top + 40; y++) for (let x = 0; x < p.w; x++) if (p.rgba[(y * p.w + x) * 4 + 3] > 128) { top = Math.min(top, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  for (let y = top; y < top + 40; y++) for (let x = 0; x < p.w; x++) {
    const dl = x - x0, dr = x1 - x;
    const cut = Math.min(dl, dr) < FLICK_W || (Math.min(dl, dr) < FLICK_ARM && y - top < FLICK_TOP);
    if (cut) p.rgba[(y * p.w + x) * 4 + 3] = 0;
  }
}

// Manual fix 2: the interior drawing carries a dark outline. Erode the alpha by ERODE px to drop it,
// then grow the remaining colours back out so the part still fills the opening it is clipped to.
const PAD_TOP = Number(process.env.PAD_TOP ?? 14);
const ERODE = Number(process.env.ERODE ?? 7);
function cleanInterior(p) {
  const { rgba, w, h } = p, n = w * h;
  let solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) solid[i] = rgba[i * 4 + 3] > 128 ? 1 : 0;
  const orig = solid.slice();
  for (let it = 0; it < ERODE; it++) {
    const nx = solid.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (solid[i] && !(solid[i - 1] && solid[i + 1] && solid[i - w] && solid[i + w])) nx[i] = 0;
    }
    solid = nx;
  }
  // grow colour outward over the original silhouette (plus a little) so the edge has no outline colour
  for (let it = 0; it < ERODE + 3; it++) {
    const nx = solid.slice(), add = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (solid[i]) continue;
      const nb = [i - 1, i + 1, i - w, i + w].filter((j) => solid[j]);
      if (nb.length) { const j = nb[0]; add.push([i, j]); }
    }
    for (const [i, j] of add) { for (let k = 0; k < 3; k++) rgba[i * 4 + k] = rgba[j * 4 + k]; nx[i] = 1; }
    solid = nx;
  }
  // Manual fix 3: the opening it is clipped to is wider than the bowl's lower corners, so lip_set
  // composes with 13% of the opening transparent. Grow the colours until the whole bounding box is solid.
  let bx0 = w, by0 = h, bx1 = 0, by1 = 0;
  for (let i = 0; i < n; i++) if (orig[i]) { const x = i % w, y = (i / w) | 0; bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
  for (let it = 0; it < Math.max(w, h); it++) {
    const add = [];
    for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
      const i = y * w + x;
      if (solid[i]) continue;
      const j = [x > bx0 ? i - 1 : -1, x < bx1 ? i + 1 : -1, y > by0 ? i - w : -1, y < by1 ? i + w : -1].find((k) => k >= 0 && solid[k]);
      if (j !== undefined) add.push([i, j]);
    }
    if (!add.length) break;
    for (const [i, j] of add) { for (let k = 0; k < 3; k++) rgba[i * 4 + k] = rgba[j * 4 + k]; solid[i] = 1; }
  }
  for (let i = 0; i < n; i++) rgba[i * 4 + 3] = solid[i] ? 255 : 0;
  // Manual fix 4: the opening's smile line rises at the corners above the bowl's flat top, so pad the top
  // with copies of the top row (the teeth band) by PAD_TOP px.
  for (let x = bx0; x <= bx1; x++) for (let k = 1; k <= PAD_TOP; k++) {
    const d = ((by0 - k) * w + x) * 4, s = (by0 * w + x) * 4;
    if (by0 - k < 0) break;
    for (let c = 0; c < 4; c++) rgba[d + c] = rgba[s + c];
  }
}

// Region of another part (the mouth interior's bottom) that spills into the body's search box.
const EXCLUDE = { body: [200, 695, 340, 728] };
function exclude(p, [ex0, ey0, ex1, ey1]) {
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const X = x + p.x0, Y = y + p.y0;
    if (X >= ex0 && X < ex1 && Y >= ey0 && Y < ey1) p.rgba[(y * p.w + x) * 4 + 3] = 0;
  }
}

const boxes = {};
for (const [name, box] of Object.entries(BOXES)) {
  const p = cutBox(box, { despill: name !== 'mouth_interior' }); // interior: edge is eroded away anyway, and despill would turn the pink tongue orange
  if (EXCLUDE[name]) exclude(p, EXCLUDE[name]);
  // Round 4 manual fixes are opt-in here (FIX_FLICKS=1, FIX_INTERIOR=1) so round 5 can test whether they are still needed.
  if (name === 'mouth_keyed' && process.env.FIX_FLICKS) trimFlicks(p);
  if (name === 'mouth_interior' && process.env.FIX_INTERIOR) cleanInterior(p);
  dropSpecks(p, name === 'mouth_keyed' ? 15 : 40);
  boxes[name] = await save(name, p);
}
fs.writeFileSync(path.join(outDir, 'boxes.json'), JSON.stringify({ source: 'chars/fox-parts-v2/sheet.png', sheet: [W, H], boxes }, null, 2));
console.log(JSON.stringify(boxes));
