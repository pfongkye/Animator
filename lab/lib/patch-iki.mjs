// Patches @ikijs/mcp in lab/node_modules so a keyed mouth's lower lip does not turn into spikes.
// Usage: node lib/patch-iki.mjs   (from lab/; lab/setup.sh runs it after npm ci). Safe to run again.
//
// Cause (round 9 in lab/FINDINGS.md): splitLipSet ends the outline band under the opening at the first pixel with
// luma 150 or more. Resizing the mouth and un-mixing the green leave a light, partly transparent pixel between the
// opening and the outline, so the band ends at once and the dark outline below goes to lip_lower. The closed-mouth
// warp then stretches those columns into vertical spikes (the lip-ticks rule). A partly transparent pixel now
// continues the band. Remove this patch once Iki fixes the band rule upstream.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PATCHED_VERSION = '0.41.0';
const FILES = ['dist/cli.js', 'dist/index.js'];
const BAND = /(while \(y < h && y - bot\[x\] < bandCap && alpha\(y \* w \+ x\) >= import_editor\d+\.ALPHA_OPAQUE && )luma\(frame, \(y \* w \+ x\) \* 4\) < BAND_LUMA\)/;
const DONE = /luma\(frame, \(y \* w \+ x\) \* 4\) < BAND_LUMA \|\| alpha\(y \* w \+ x\) < 255\)\)/;

export function patchBandLine(text) {
  if (DONE.test(text)) return { text, changed: false };
  if (!BAND.test(text)) throw new Error('band line not found: the Iki source changed, check the patch against it');
  return { text: text.replace(BAND, '$1(luma(frame, (y * w + x) * 4) < BAND_LUMA || alpha(y * w + x) < 255))'), changed: true };
}

/** Patches the dist files of @ikijs/mcp under `lab`. Returns the files it changed. */
export function patchIki(lab) {
  const pkg = path.join(lab, 'node_modules/@ikijs/mcp');
  const { version } = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'));
  if (version !== PATCHED_VERSION) throw new Error(`found @ikijs/mcp ${version}, the patch is for ${PATCHED_VERSION}: check whether Iki fixed the lip band, then update or remove lab/lib/patch-iki.mjs`);
  const changed = [];
  for (const f of FILES) {
    const file = path.join(pkg, f);
    const r = patchBandLine(fs.readFileSync(file, 'utf8'));
    if (r.changed) { fs.writeFileSync(file, r.text); changed.push(f); }
  }
  return changed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lab = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const changed = patchIki(lab);
  console.log(changed.length ? `patched @ikijs/mcp ${PATCHED_VERSION}: ${changed.join(', ')}` : `@ikijs/mcp ${PATCHED_VERSION} already patched`);
}
