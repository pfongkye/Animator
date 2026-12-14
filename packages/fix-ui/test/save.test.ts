// Criterion 17 and the save route: PNG, .orig.png once, checks.json equal to a fresh `parts check`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { MAX_SAVE_PIXELS } from '../server/app.js';
import { copyFixture, PARTS_BIN, partsDetect, readAll, SHEET1, start, tmpDir, type Running } from './helpers.js';

const apps: Running[] = [];
afterAll(async () => { for (const a of apps) await a.close(); });
async function open(dir: string): Promise<Running> { const a = await start({ dir }); apps.push(a); return a; }

/** Raw request, so the test can set Host freely (fetch ignores it). */
function rawPost(base: string, p: string, headers: Record<string, string>, body: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const u = new URL(base);
    const req = http.request({ host: u.hostname, port: u.port, method: 'POST', path: p, headers }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode ?? 0)); });
    req.on('error', reject);
    req.end(body);
  });
}

interface Raw { data: Buffer; width: number; height: number }
async function readRaw(file: string): Promise<Raw> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
const toPng = (r: Raw) => sharp(r.data, { raw: { width: r.width, height: r.height, channels: 4 } }).png().toBuffer();
const b64 = (b: Buffer) => b.toString('base64');
const setPx = (r: Raw, x: number, y: number, c: number[]) => { r.data.set(c, (y * r.width + x) * 4); };
const failures = (parts: any[], id: string) => parts.find((p) => p.id === id).failures.map((f: any) => f.rule);

/** Runs the real `parts check` on a copy of the folder and returns its checks.json text. */
function freshCheck(dir: string): string {
  const copy = path.join(tmpDir(), 'copy');
  fs.cpSync(dir, copy, { recursive: true });
  try { execFileSync('node', [PARTS_BIN, 'check', copy], { stdio: 'pipe' }); } catch { /* exit 1 when a part fails */ }
  return fs.readFileSync(path.join(copy, 'checks.json'), 'utf8');
}

/** Clears the outermost row and column on every side, which removes edge-touch. */
function clearBorder(r: Raw): void {
  for (let x = 0; x < r.width; x++) { setPx(r, x, 0, [0, 0, 0, 0]); setPx(r, x, r.height - 1, [0, 0, 0, 0]); }
  for (let y = 0; y < r.height; y++) { setPx(r, 0, y, [0, 0, 0, 0]); setPx(r, r.width - 1, y, [0, 0, 0, 0]); }
}

describe('17: save', () => {
  it('writes the PNG, creates <part>.orig.png once, and checks.json equals a fresh `parts check`', async () => {
    const dir = path.join(tmpDir(), 'parts');
    partsDetect(SHEET1, dir);
    const app = await open(dir);
    const originalBytes = fs.readFileSync(path.join(dir, 'body.png'));
    const before = await app.get('/api/parts');
    expect(failures(before.parts, 'body')).toContain('edge-touch');
    expect(fs.existsSync(path.join(dir, 'body.orig.png'))).toBe(false);

    const raw = await readRaw(path.join(dir, 'body.png'));
    clearBorder(raw);
    const edited = await toPng(raw);
    const r = await app.post('/api/part/body/save', { data: b64(edited) });
    expect(r.status).toBe(200);
    expect(failures(r.json.parts, 'body')).not.toContain('edge-touch');

    expect(fs.readFileSync(path.join(dir, 'body.png')).equals(edited)).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'body.orig.png')).equals(originalBytes)).toBe(true);
    const checksText = fs.readFileSync(path.join(dir, 'checks.json'), 'utf8');
    expect(checksText).toBe(freshCheck(dir));
    expect(checksText).not.toBe(JSON.stringify(JSON.parse(checksText).map((c: any) => (c.id === 'body' ? { ...c, failures: before.parts.find((p: any) => p.id === 'body').failures } : c)), null, 2) + '\n');
    // The folder reads back as the save answered, from checks.json (newer than every PNG).
    expect((await app.get('/api/parts')).parts).toEqual(r.json.parts);
    const t = fs.statSync(path.join(dir, 'checks.json')).mtimeMs;
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.png'))) expect(fs.statSync(path.join(dir, f)).mtimeMs).toBeLessThanOrEqual(t);

    // A second save leaves .orig.png as it is.
    const again = await readRaw(path.join(dir, 'body.png'));
    setPx(again, 100, 100, [1, 2, 3, 255]);
    expect((await app.post('/api/part/body/save', { data: b64(await toPng(again)) })).status).toBe(200);
    expect(fs.readFileSync(path.join(dir, 'body.orig.png')).equals(originalBytes)).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8')).toBe(freshCheck(dir));
  });

  it('an edit that adds an edge touch adds the failure to checks.json', async () => {
    const dir = path.join(tmpDir(), 'parts');
    partsDetect(SHEET1, dir);
    const app = await open(dir);
    expect(failures((await app.get('/api/parts')).parts, 'nose')).not.toContain('edge-touch');
    const raw = await readRaw(path.join(dir, 'nose.png'));
    for (let x = 10; x < 60; x++) setPx(raw, x, 0, [20, 20, 20, 255]);
    const r = await app.post('/api/part/nose/save', { data: b64(await toPng(raw)) });
    expect(failures(r.json.parts, 'nose')).toContain('edge-touch');
    const checks = JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8'));
    expect(checks.find((c: any) => c.id === 'nose').failures.map((f: any) => f.rule)).toContain('edge-touch');
    expect(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8')).toBe(freshCheck(dir));
  });

  it('works on a folder with boxes.json only (no parts.json) and writes checks.json for its part list', async () => {
    const dir = copyFixture();
    const app = await open(dir);
    expect(fs.existsSync(path.join(dir, 'checks.json'))).toBe(false);
    const raw = await readRaw(path.join(dir, 'brow.png'));
    setPx(raw, 5, 5, [9, 9, 9, 255]);
    const r = await app.post('/api/part/brow/save', { data: b64(await toPng(raw)) });
    expect(r.status).toBe(200);
    const checks = JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8'));
    expect(checks.map((c: any) => c.id)).toEqual(r.json.parts.map((p: any) => p.id));
    expect(checks).toHaveLength(10);
    expect(fs.existsSync(path.join(dir, 'brow.orig.png'))).toBe(true);
    expect((await app.get('/api/parts')).parts).toEqual(r.json.parts);
  });

  it('serves the original and the exact RGBA bytes', async () => {
    const dir = copyFixture();
    const app = await open(dir);
    expect((await fetch(`${app.base}/api/part/nose.orig.png`)).status).toBe(404);
    const raw = await readRaw(path.join(dir, 'nose.png'));
    setPx(raw, 3, 3, [90, 100, 110, 77]);
    setPx(raw, 4, 3, [11, 22, 33, 0]);
    await app.post('/api/part/nose/save', { data: b64(await toPng(raw)) });
    const orig = await fetch(`${app.base}/api/part/nose.orig.png`);
    expect(orig.status).toBe(200);
    expect(Buffer.from(await orig.arrayBuffer()).equals(fs.readFileSync(path.join(dir, 'nose.orig.png')))).toBe(true);
    const res = await fetch(`${app.base}/api/part/nose/rgba`);
    expect([res.headers.get('x-width'), res.headers.get('x-height')]).toEqual([String(raw.width), String(raw.height)]);
    const got = Buffer.from(await res.arrayBuffer());
    expect(got.subarray((3 * raw.width + 3) * 4, (3 * raw.width + 3) * 4 + 4)).toEqual(Buffer.from([90, 100, 110, 77]));
    expect(got.equals(raw.data)).toBe(true);
  });

  describe('rejects bad requests and leaves every file unchanged', () => {
    const good = async () => toPng({ data: Buffer.alloc(8 * 8 * 4, 255), width: 8, height: 8 });
    it('bad id, unknown part, not base64, not an image, a JPEG, too many pixels', async () => {
      const dir = copyFixture();
      const app = await open(dir);
      const before = readAll(dir);
      const png = b64(await good());
      expect((await app.post('/api/part/..%2Fx/save', { data: png })).status).toBe(400);
      expect((await app.post('/api/part/a.b/save', { data: png })).status).toBe(400);
      expect((await app.post('/api/part/nope/save', { data: png })).status).toBe(404);
      expect((await app.post('/api/part/nose/save', {})).status).toBe(400);
      expect((await app.post('/api/part/nose/save', { data: 'not base64!' })).status).toBe(400);
      expect((await app.post('/api/part/nose/save', { data: b64(Buffer.from('hello world')) })).status).toBe(400);
      const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).jpeg().toBuffer();
      expect((await app.post('/api/part/nose/save', { data: b64(jpeg) })).status).toBe(400);
      const side = Math.ceil(Math.sqrt(MAX_SAVE_PIXELS)) + 1;
      const huge = await sharp({ create: { width: side, height: side, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png({ compressionLevel: 9 }).toBuffer();
      expect((await app.post('/api/part/nose/save', { data: b64(huge) })).status).toBe(400);
      const after = readAll(dir);
      expect([...after.keys()]).toEqual([...before.keys()]);
      for (const [k, v] of before) expect(after.get(k)!.equals(v), k).toBe(true);
    }, 60000);

    it('wrong Content-Type and a foreign Origin', async () => {
      const dir = copyFixture();
      const app = await open(dir);
      const before = readAll(dir);
      const body = JSON.stringify({ data: b64(await good()) });
      const host = new URL(app.base).host;
      const json = { 'content-type': 'application/json' };
      expect(await rawPost(app.base, '/api/part/nose/save', { host, 'content-type': 'text/plain' }, body)).toBe(415);
      expect(await rawPost(app.base, '/api/part/nose/save', { ...json, host, origin: 'http://evil.example' }, body)).toBe(403);
      expect(await rawPost(app.base, '/api/part/nose/save', { ...json, host: 'evil.example' }, body)).toBe(403);
      for (const [k, v] of before) expect(readAll(dir).get(k)!.equals(v), k).toBe(true);
    });
  });
});
