// Run: node --test lab/lib/patch-iki.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { patchBandLine, patchIki } from './patch-iki.mjs';

const BAND = '    while (y < h && y - bot[x] < bandCap && alpha(y * w + x) >= import_editor10.ALPHA_OPAQUE && luma(frame, (y * w + x) * 4) < BAND_LUMA)\n      y++;\n';

test('patchBandLine lets a partly transparent fringe pixel continue the outline band', () => {
  const { text, changed } = patchBandLine(BAND);
  assert.equal(changed, true);
  assert.match(text, /\(luma\(frame, \(y \* w \+ x\) \* 4\) < BAND_LUMA \|\| alpha\(y \* w \+ x\) < 255\)\)/);
});

test('patchBandLine is idempotent', () => {
  const once = patchBandLine(BAND).text;
  assert.deepEqual(patchBandLine(once), { text: once, changed: false });
});

test('patchBandLine throws when the line is not there', () => {
  assert.throws(() => patchBandLine('nothing to see'), /band line not found/);
});

function fakePackage(version, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iki-'));
  const pkg = path.join(dir, 'node_modules/@ikijs/mcp');
  fs.mkdirSync(path.join(pkg, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ version }));
  for (const f of ['cli.js', 'index.js']) fs.writeFileSync(path.join(pkg, 'dist', f), body);
  return dir;
}

test('patchIki patches both dist files of the pinned version', () => {
  const lab = fakePackage('0.41.0', BAND);
  assert.deepEqual(patchIki(lab), ['dist/cli.js', 'dist/index.js']);
  assert.deepEqual(patchIki(lab), []);
  fs.rmSync(lab, { recursive: true, force: true });
});

test('patchIki refuses another @ikijs/mcp version', () => {
  const lab = fakePackage('0.42.0', BAND);
  assert.throws(() => patchIki(lab), /@ikijs\/mcp 0.42.0, the patch is for 0.41.0/);
  fs.rmSync(lab, { recursive: true, force: true });
});
