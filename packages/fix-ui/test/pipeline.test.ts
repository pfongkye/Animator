// Criteria 18 and 19: layout editor, after-save pipeline, Iki preview, and the same without Iki.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { ikiInstalled } from '../server/iki.js';
import { LAB_DIR } from '../server/app.js';
import { copyCharacter, copyFixture, partsDetect, readAll, SHEET1, start, tmpDir, type Running } from './helpers.js';

const apps: Running[] = [];
afterAll(async () => { for (const a of apps) await a.close(); });
const open = async (o: Parameters<typeof start>[0]) => { const a = await start(o); apps.push(a); return a; };

const hasIki = ikiInstalled(LAB_DIR);
const NO_IKI = `skipped: Iki is not installed (${path.join(LAB_DIR, 'node_modules/@ikijs/mcp')} is missing, run lab/setup.sh --pipeline)`;
const withIki = hasIki ? it : it.skip.bind(it);
/** An Iki root that does not exist. */
const MISSING_IKI = path.join(tmpDir(), 'no-lab');
const step = (p: any, name: string) => p.steps.find((s: any) => s.name === name);
const lip = (p: any) => p.composed.find((c: any) => c.rule === 'lip-ticks');

describe('layout editor: GET and POST /api/layout', () => {
  it('lists every role of layout.json with src, cx, cy, w', async () => {
    const { parts, root } = copyCharacter();
    const app = await open({ dir: parts, ikiRoot: MISSING_IKI });
    const l = await app.get('/api/layout');
    const file = JSON.parse(fs.readFileSync(path.join(root, 'layout.json'), 'utf8'));
    expect(l.shape).toBe('wrapped');
    expect(l.file).toBe(path.join('..', 'layout.json'));
    expect(l.rows.map((r: any) => r.role)).toEqual(Object.keys(file.layout));
    expect(l.rows.find((r: any) => r.role === 'mouth_inner')).toEqual({ role: 'mouth_inner', ...file.layout.mouth_inner });
  });

  it('reports no layout for a folder without layout.json', async () => {
    const app = await open({ dir: copyFixture(), ikiRoot: MISSING_IKI });
    expect(await app.get('/api/layout')).toEqual({ file: null, shape: null, rows: [] });
    expect((await app.post('/api/layout', { layout: {} })).status).toBe(404);
  });

  it('writes only the changed numbers: shape, key order, indent, warnings and final newline stay', async () => {
    const { parts, root } = copyCharacter();
    const file = path.join(root, 'layout.json');
    const before = fs.readFileSync(file, 'utf8');
    const app = await open({ dir: parts, ikiRoot: MISSING_IKI });
    const r = await app.post('/api/layout', { layout: { mouth_inner: { cx: 551, w: 300 } } });
    expect(r.status).toBe(200);
    const after = fs.readFileSync(file, 'utf8');
    const expected = before.replace(/("mouth_inner": \{[^}]*?"cx": )\d+/, '$1551').replace(/("mouth_inner": \{[^}]*?"w": )\d+/, '$1300');
    expect(after).toBe(expected);
    expect(after).not.toBe(before);
    expect(Object.keys(JSON.parse(after))).toEqual(Object.keys(JSON.parse(before)));
  });

  it('accepts a flat map (the layout of compose-args.json) and keeps it flat', async () => {
    const { parts, root } = copyCharacter();
    const flat = JSON.parse(fs.readFileSync(path.join(root, 'layout.json'), 'utf8')).layout;
    fs.writeFileSync(path.join(root, 'layout.json'), JSON.stringify(flat));
    const app = await open({ dir: parts, ikiRoot: MISSING_IKI });
    expect((await app.get('/api/layout')).shape).toBe('flat');
    const r = await app.post('/api/layout', { layout: { mouth_inner: { w: 250 } } });
    expect(r.status).toBe(200);
    const after = JSON.parse(fs.readFileSync(path.join(root, 'layout.json'), 'utf8'));
    expect(Object.keys(after)).toEqual(Object.keys(flat));
    expect(after.mouth_inner).toEqual({ ...flat.mouth_inner, w: 250 });
  });

  it('rejects bad values with 400 and leaves the file as it is', async () => {
    const { parts, root } = copyCharacter();
    const file = path.join(root, 'layout.json');
    const before = fs.readFileSync(file, 'utf8');
    const app = await open({ dir: parts, ikiRoot: MISSING_IKI });
    const bad: [unknown, RegExp][] = [
      [{ nose_x: { w: 5 } }, /unknown role/],
      [{ mouth_inner: { w: 0 } }, /greater than 0/],
      [{ mouth_inner: { w: -4 } }, /greater than 0/],
      [{ mouth_inner: { w: '200' } }, /finite number/],
      [{ mouth_inner: { cx: null } }, /finite number/],
      [{ mouth_inner: { cx: 1e9 } }, /within/],
      [{ mouth_inner: { w: 200.5 } }, /whole number/],
      [{ mouth_inner: { src: 'other.png' } }, /src cannot change/],
      [[], /object of roles/],
      [{ mouth_inner: 5 }, /expected an object/],
    ];
    for (const [layout, re] of bad) {
      const r = await app.post('/api/layout', { layout });
      expect(r.status, JSON.stringify(layout)).toBe(400);
      expect(r.json.error).toMatch(re);
    }
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });
});

describe('18: layout change and lip-ticks (with Iki)', () => {
  withIki('mouth_inner.w 200 gives lip-ticks 0 %, 320 gives 7.2 %, and layout.json holds the value', async () => {
    const { parts, root } = copyCharacter();
    const app = await open({ dir: parts });
    const a = await app.post('/api/layout', { layout: { mouth_inner: { w: 200 } } });
    expect(a.status).toBe(200);
    expect(JSON.parse(fs.readFileSync(path.join(root, 'layout.json'), 'utf8')).layout.mouth_inner.w).toBe(200);
    expect(step(a.json.pipeline, 'compose').status).toBe('run');
    expect(lip(a.json.pipeline).measured).toBe(0);
    expect(lip(a.json.pipeline).passed).toBe(true);
    const b = await app.post('/api/layout', { layout: { mouth_inner: { w: 320 } } });
    expect(JSON.parse(fs.readFileSync(path.join(root, 'layout.json'), 'utf8')).layout.mouth_inner.w).toBe(320);
    expect(lip(b.json.pipeline).measured).toBe(7.2);
    expect(lip(b.json.pipeline).passed).toBe(false);
    expect(lip(b.json.pipeline).message).toBe('preview: lip-ticks: 7.2 % of lip line columns measured, limit 1');
    expect(b.json.pipeline.composed.find((c: any) => c.rule === 'chin-v')).toMatchObject({ rule: 'chin-v', passed: false });
  });
  if (!hasIki) it(`18 ${NO_IKI}`, () => { expect(hasIki).toBe(false); });
});

describe('19: after a save', () => {
  withIki('with Iki: preview.png exists within 30 s of the save, steps in order, layout.json untouched', async () => {
    const { parts, root } = copyCharacter();
    const layoutBefore = fs.readFileSync(path.join(root, 'layout.json'));
    const app = await open({ dir: parts });
    const png = fs.readFileSync(path.join(parts, 'nose.png'));
    const t0 = Date.now();
    const r = await app.post('/api/part/nose/save', { data: png.toString('base64') });
    const res = await fetch(`${app.base}/api/preview.png`);
    const seconds = (Date.now() - t0) / 1000;
    console.log(`19: save to preview ${seconds.toFixed(1)} s`);
    expect(r.status).toBe(200);
    expect(res.status).toBe(200);
    const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['png', 1100, 1100]);
    expect(seconds).toBeLessThan(30);
    expect(r.json.pipeline.steps.map((s: any) => s.name)).toEqual(['check', 'fix', 'place', 'compose', 'check-composed']);
    expect(step(r.json.pipeline, 'check').status).toBe('run');
    expect(step(r.json.pipeline, 'compose').status).toBe('run');
    expect(step(r.json.pipeline, 'place')).toMatchObject({ status: 'skipped', reason: expect.stringContaining('kept') });
    expect(r.json.pipeline.iki).toEqual({ installed: true });
    expect(r.json.pipeline.composed.map((c: any) => c.rule)).toEqual(['lip-ticks', 'chin-v']);
    expect(fs.readFileSync(path.join(root, 'layout.json')).equals(layoutBefore)).toBe(true);
    // The parts folder has no layers and no work files.
    expect(fs.readdirSync(parts).filter((f) => !f.endsWith('.png')).sort()).toEqual(['boxes.json', 'checks.json']);
  });
  if (!hasIki) it(`19 with Iki ${NO_IKI}`, () => { expect(hasIki).toBe(false); });

  it('without Iki: 200, exact panel text source, check ran, compose and check-composed skipped, checks.json updated', async () => {
    const { parts, root } = copyCharacter();
    const layoutBefore = fs.readFileSync(path.join(root, 'layout.json'));
    const app = await open({ dir: parts, ikiRoot: MISSING_IKI });
    const png = fs.readFileSync(path.join(parts, 'nose.png'));
    const r = await app.post('/api/part/nose/save', { data: png.toString('base64') });
    expect(r.status).toBe(200);
    expect(r.json.pipeline.iki).toEqual({ installed: false });
    expect(step(r.json.pipeline, 'check').status).toBe('run');
    expect(step(r.json.pipeline, 'compose')).toMatchObject({ status: 'skipped', reason: 'Iki not installed' });
    expect(step(r.json.pipeline, 'check-composed')).toMatchObject({ status: 'skipped', reason: 'Iki not installed' });
    expect(r.json.pipeline.preview).toBe(false);
    expect(r.json.pipeline.composed).toEqual([]);
    const checks = JSON.parse(fs.readFileSync(path.join(parts, 'checks.json'), 'utf8'));
    expect(checks.map((c: any) => c.id)).toContain('nose');
    expect((await fetch(`${app.base}/api/preview.png`)).status).toBe(404);
    expect(fs.readFileSync(path.join(root, 'layout.json')).equals(layoutBefore)).toBe(true);
    // A layout save works the same way.
    const l = await app.post('/api/layout', { layout: { mouth_inner: { w: 320 } } });
    expect(l.status).toBe(200);
    expect(l.json.pipeline.iki.installed).toBe(false);
  });
});

describe('pipeline rules', () => {
  it('fix runs on a copy: the user files stay byte equal (folder from parts detect)', async () => {
    const dir = path.join(tmpDir(), 'detected');
    partsDetect(SHEET1, dir);
    const app = await open({ dir, ikiRoot: MISSING_IKI });
    const png = fs.readFileSync(path.join(dir, `${JSON.parse(fs.readFileSync(path.join(dir, 'parts.json'), 'utf8'))[0].id}.png`));
    const id = JSON.parse(fs.readFileSync(path.join(dir, 'parts.json'), 'utf8'))[0].id;
    const before = readAll(dir);
    const r = await app.post(`/api/part/${id}/save`, { data: png.toString('base64') });
    expect(r.status).toBe(200);
    expect(step(r.json.pipeline, 'fix').status).toBe('run');
    expect(step(r.json.pipeline, 'place')).toMatchObject({ status: 'skipped', reason: 'no layout.json and no landmarks.json' });
    const after = readAll(dir);
    for (const [f, b] of before) if (f !== 'checks.json' && f !== `${id}.orig.png`) expect(after.get(f)!.equals(b), f).toBe(true);
    expect([...after.keys()].filter((f) => !before.has(f)).sort()).toEqual(['checks.json', `${id}.orig.png`]);
  });

  it('fix is skipped without parts.json, with the reason', async () => {
    const app = await open({ dir: copyFixture(), ikiRoot: MISSING_IKI });
    const r = await app.post('/api/pipeline', {});
    expect(r.status).toBe(200);
    expect(step(r.json, 'fix')).toMatchObject({ status: 'skipped', reason: expect.stringContaining('no parts.json') });
  });

  it('place runs only when there is a landmarks.json and no layout.json, and never replaces a saved layout', async () => {
    const landmarks = path.join(LAB_DIR, 'chars/fox/landmarks.json');
    const { parts, root } = copyCharacter();
    fs.copyFileSync(landmarks, path.join(root, 'landmarks.json'));
    const app = await open({ dir: parts, ikiRoot: MISSING_IKI });
    await app.post('/api/layout', { layout: { mouth_inner: { w: 201 } } });
    const before = fs.readFileSync(path.join(root, 'layout.json'), 'utf8');
    const r = await app.post('/api/pipeline', {});
    expect(step(r.json, 'place').status).toBe('skipped');
    expect(fs.readFileSync(path.join(root, 'layout.json'), 'utf8')).toBe(before);
    // Without a layout the same folder gets one from landmarks.json.
    fs.rmSync(path.join(root, 'layout.json'));
    const r2 = await app.post('/api/pipeline', {});
    expect(step(r2.json, 'place').status).toBe('run');
    expect(fs.existsSync(path.join(parts, 'layout.json'))).toBe(true);
    expect(Object.keys(JSON.parse(fs.readFileSync(path.join(parts, 'layout.json'), 'utf8')))).toEqual(['layout', 'warnings']);
  });

  it('runs do not overlap: three at once all finish with the same result shape', async () => {
    const { parts } = copyCharacter();
    const app = await open({ dir: parts });
    const rs = await Promise.all([1, 2, 3].map(() => app.post('/api/pipeline', {})));
    for (const r of rs) { expect(r.status).toBe(200); expect(r.json.steps).toHaveLength(5); }
    if (hasIki) expect((await fetch(`${app.base}/api/preview.png`)).status).toBe(200);
  });

  it('a missing part file fails the compose step, keeps HTTP status 200 and leaves no stale preview', async () => {
    if (!hasIki) return;
    const { parts } = copyCharacter();
    const app = await open({ dir: parts });
    await app.post('/api/pipeline', {});
    expect((await fetch(`${app.base}/api/preview.png`)).status).toBe(200);
    fs.rmSync(path.join(parts, 'face.png'));
    const r = await app.post('/api/pipeline', {});
    expect(r.status).toBe(200);
    expect(step(r.json, 'compose').status).toBe('failed');
    expect(step(r.json, 'check-composed')).toMatchObject({ status: 'skipped' });
    expect(r.json.preview).toBe(false);
    expect((await fetch(`${app.base}/api/preview.png`)).status).toBe(404);
  });
});
