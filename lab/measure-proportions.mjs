// Usage: node lab/measure-proportions.mjs <png> (run from packages/parts so sharp resolves via NODE_PATH or copy)
// Keys out magenta #FF00FF, then prints per-row foreground extents and region maxima.
import { createRequire } from 'node:module';
const require = createRequire(new URL('../packages/parts/package.json', import.meta.url));
const sharp = require('sharp');
const file = process.argv[2] ?? 'assets/image_9300b2fd.png';
const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
const fg = (x, y) => { const i = (y * W + x) * 4; return data[i + 3] > 128 && !(data[i] > 200 && data[i + 2] > 200 && data[i + 1] < 80); };
const rows = [];
let top = -1, bot = -1;
for (let y = 0; y < H; y++) {
  let mn = -1, mx = -1, n = 0;
  for (let x = 0; x < W; x++) if (fg(x, y)) { if (mn < 0) mn = x; mx = x; n++; }
  rows.push({ mn, mx, w: n ? mx - mn + 1 : 0 });
  if (n) { if (top < 0) top = y; bot = y; }
}
console.log({ W, H, top, bot });
const maxIn = (a, b) => { let best = { w: 0, y: 0 }; for (let y = a; y <= b; y++) if (rows[y].w > best.w) best = { w: rows[y].w, y, mn: rows[y].mn, mx: rows[y].mx }; return best; };
const minIn = (a, b) => { let best = { w: 1e9, y: 0 }; for (let y = a; y <= b; y++) if (rows[y].w && rows[y].w < best.w) best = { w: rows[y].w, y, mn: rows[y].mn, mx: rows[y].mx }; return best; };
console.log('head max 250-340', maxIn(250, 340));
console.log('chin min 300-420', minIn(300, 420));
for (const [a, b] of [[400, 440], [440, 520], [520, 600], [600, 760], [760, 890]]) console.log(a, b, maxIn(a, b));
for (const y of [380, 400, 420, 440, 460, 480, 500]) console.log('row', y, rows[y]);
