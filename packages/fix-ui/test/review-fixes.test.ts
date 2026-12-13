import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { copyFixture, ROOT, SHEET1, sheetBody, start, tmpDir, type Running } from './helpers.js';

const running: Running[] = [];
async function up(options: Parameters<typeof start>[0]) {
  const r = await start(options);
  running.push(r);
  return r;
}
afterEach(async () => { while (running.length) await running.pop()!.close(); });

/** Raw request, so tests can set Host, Origin and Content-Type freely. */
function raw(base: string, method: string, p: string, headers: Record<string, string>, body?: string): Promise<{ status: number; text: string }> {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, method, path: p, headers }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

describe('review 1: Host, Origin and Content-Type checks', () => {
  it('rejects a POST that is not application/json and writes nothing', async () => {
    const out = path.join(tmpDir(), 'out');
    const app = await up({ dir: out });
    await app.post('/api/sheet/open', sheetBody(SHEET1));
    const host = new URL(app.base).host;
    const r = await raw(app.base, 'POST', '/api/sheet/continue', { host, 'content-type': 'text/plain' }, JSON.stringify({ outDir: out }));
    expect(r.status).toBe(415);
    expect(fs.existsSync(out)).toBe(false);
  });

  it('rejects a foreign Origin and a foreign Host, for POST and GET', async () => {
    const out = path.join(tmpDir(), 'out');
    const app = await up({ dir: out });
    await app.post('/api/sheet/open', sheetBody(SHEET1));
    const host = new URL(app.base).host;
    const json = { 'content-type': 'application/json' };
    const origin = await raw(app.base, 'POST', '/api/sheet/continue', { ...json, host, origin: 'http://evil.example' }, JSON.stringify({ outDir: out }));
    expect(origin.status).toBe(403);
    const hostile = await raw(app.base, 'POST', '/api/sheet/continue', { ...json, host: 'evil.example' }, JSON.stringify({ outDir: out }));
    expect(hostile.status).toBe(403);
    expect((await raw(app.base, 'GET', '/api/state', { host: 'evil.example' })).status).toBe(403);
    expect((await raw(app.base, 'GET', '/api/state', { host, origin: 'http://evil.example' })).status).toBe(403);
    expect(fs.existsSync(out)).toBe(false);
  });

  it('accepts the same-origin request', async () => {
    const app = await up({ dir: path.join(tmpDir(), 'out') });
    const host = new URL(app.base).host;
    expect((await raw(app.base, 'GET', '/api/state', { host, origin: `http://${host}` })).status).toBe(200);
    expect((await raw(app.base, 'GET', '/api/state', { host: `localhost:${new URL(app.base).port}` })).status).toBe(200);
  });
});

describe('review 3: malformed URL', () => {
  it('answers 400 and the server keeps running', async () => {
    const app = await up({ dir: copyFixture() });
    const host = new URL(app.base).host;
    expect((await raw(app.base, 'GET', '/%E0%A4%A', { host })).status).toBe(400);
    expect((await raw(app.base, 'GET', '/api/part/%E0%A4%A.png', { host })).status).toBe(400);
    expect((await raw(app.base, 'GET', '/api/state', { host })).status).toBe(200);
  });
});

describe('review 4: --sheet file that is not an image', () => {
  const bad = () => {
    const f = path.join(tmpDir(), 'fake.jpg');
    fs.writeFileSync(f, 'this is text');
    return f;
  };

  it('the server reports the error on /api/state only, and other routes are not 500', async () => {
    const app = await up({ sheetPath: bad(), dir: path.join(tmpDir(), 'out') });
    const state = await app.get('/api/state');
    expect(state.error).toMatch(/./);
    expect(state.view).toBe('empty');
    // Opening a good sheet still works.
    const r = await app.post('/api/sheet/open', sheetBody(SHEET1));
    expect(r.status).toBe(200);
    expect((await fetch(app.base + '/api/sheet')).status).toBe(200);
  });

  it('the CLI exits 1 with a message', async () => {
    const child = spawn('node', [path.join(ROOT, 'packages/fix-ui/bin/fix-ui.mjs'), '--sheet', bad(), path.join(tmpDir(), 'out')], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    const code = await new Promise<number | null>((r) => child.on('exit', r));
    expect(code).toBe(1);
    expect(err).toContain('is not an image');
  });
});

describe('review 5: preview route returns the boxes Continue writes', () => {
  it('area after a box edit is width x height and a merge keeps the larger piece after the edit', async () => {
    const out = path.join(tmpDir(), 'out');
    const app = await up({ dir: out });
    const { json: sheet } = await app.post('/api/sheet/open', sheetBody(SHEET1));
    const iris = sheet.boxes.find((b: any) => b.label === 'iris'), eye = sheet.boxes.find((b: any) => b.label === 'eyewhite');
    expect(eye.area).toBeGreaterThan(iris.area);
    const edits = [{ op: 'box', id: iris.id, bbox: { x: 0, y: 0, width: 900, height: 900 } }, { op: 'merge', ids: [iris.id, eye.id] }];
    const { status, json } = await app.post('/api/sheet/preview', { edits });
    expect(status).toBe(200);
    expect(json.boxes.some((b: any) => b.id === iris.id)).toBe(true);
    expect(json.boxes.some((b: any) => b.id === eye.id)).toBe(false);
    expect(json.boxes.find((b: any) => b.id === iris.id).area).toBe(900 * 900);
    await app.post('/api/sheet/continue', { outDir: out, edits });
    const parts = JSON.parse(fs.readFileSync(path.join(out, 'parts.json'), 'utf8'));
    expect(parts.map((p: any) => p.id).sort()).toEqual(json.boxes.map((b: any) => b.id).sort());
    expect((await app.post('/api/sheet/preview', { edits: [{ op: 'drop', id: 'nope' }] })).status).toBe(400);
  });
});

describe('review 6: Continue over an existing folder', () => {
  it('removes the PNG of a part dropped in the second run', async () => {
    const out = path.join(tmpDir(), 'out');
    const app = await up({ dir: out });
    const { json: sheet } = await app.post('/api/sheet/open', sheetBody(SHEET1));
    await app.post('/api/sheet/continue', { outDir: out, edits: [] });
    const body = sheet.boxes.find((b: any) => b.label === 'body');
    expect(fs.existsSync(path.join(out, `${body.id}.png`))).toBe(true);
    fs.writeFileSync(path.join(out, 'keep.orig.png'), 'x');
    expect((await app.post('/api/sheet/continue', { outDir: out, edits: [{ op: 'drop', id: body.id }] })).status).toBe(409);
    const r = await app.post('/api/sheet/continue', { outDir: out, overwrite: true, edits: [{ op: 'drop', id: body.id }] });
    expect(r.status).toBe(200);
    expect(fs.existsSync(path.join(out, `${body.id}.png`))).toBe(false);
    expect(fs.existsSync(path.join(out, 'keep.orig.png'))).toBe(true);
    expect(r.json.parts.length).toBe(7);
    expect(fs.readdirSync(out).filter((f) => f.endsWith('.png') && !f.endsWith('.orig.png')).length).toBe(7);
  });

  it('keeps PNGs that no parts.json listed, even with names that are not part ids', async () => {
    const out = path.join(tmpDir(), 'out');
    const app = await up({ dir: out });
    const { json: sheet } = await app.post('/api/sheet/open', sheetBody(SHEET1));
    await app.post('/api/sheet/continue', { outDir: out, edits: [] });
    for (const f of ['my photo.png', 'shot.1.png', 'IMG_0001.png']) fs.writeFileSync(path.join(out, f), 'x');
    const body = sheet.boxes.find((b: any) => b.label === 'body');
    const r = await app.post('/api/sheet/continue', { outDir: out, overwrite: true, edits: [{ op: 'drop', id: body.id }] });
    expect(r.status).toBe(200);
    expect(fs.existsSync(path.join(out, `${body.id}.png`))).toBe(false);
    for (const f of ['my photo.png', 'shot.1.png', 'IMG_0001.png']) expect(fs.existsSync(path.join(out, f))).toBe(true);
  });

  it('does not delete anything in a folder holding only unrelated PNGs', async () => {
    const out = path.join(tmpDir(), 'out');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'my photo.png'), 'x');
    const app = await up({ dir: out });
    await app.post('/api/sheet/open', sheetBody(SHEET1));
    const r = await app.post('/api/sheet/continue', { outDir: out, edits: [] });
    expect(r.status).toBe(200);
    expect(fs.existsSync(path.join(out, 'my photo.png'))).toBe(true);
  });

  it('clears the start error once a sheet is opened', async () => {
    const bad = path.join(tmpDir(), 'bad.png');
    fs.writeFileSync(bad, 'not an image');
    const app = await up({ dir: path.join(tmpDir(), 'out'), sheetPath: bad });
    expect((await app.get('/api/state')).error).toBeTruthy();
    await app.post('/api/sheet/open', sheetBody(SHEET1));
    expect((await app.get('/api/state')).error).toBeUndefined();
  });

  it('asks for confirmation when the folder has PNGs but no parts.json', async () => {
    const dir = copyFixture();
    const app = await up({ dir });
    await app.post('/api/sheet/open', sheetBody(SHEET1));
    expect((await app.post('/api/sheet/continue', { outDir: dir, edits: [] })).status).toBe(409);
    expect(fs.existsSync(path.join(dir, 'parts.json'))).toBe(false);
  });
});

describe('review 7: packaging', () => {
  it('test-only packages are devDependencies and npm start builds first', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));
    for (const n of ['@sparticuz/chromium', 'playwright-core', 'pngjs']) {
      expect(pkg.dependencies[n]).toBeUndefined();
      expect(pkg.devDependencies[n]).toBeDefined();
    }
    expect(pkg.scripts.start).toMatch(/^vite build && /);
  });
});
