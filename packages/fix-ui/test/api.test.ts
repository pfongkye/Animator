import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { copyFixture, FIXTURE, partsDetect, readAll, ROOT, SHEET1, SHEET2, sheetBody, start, tmpDir, type Running } from './helpers.js';

const running: Running[] = [];
async function up(options: Parameters<typeof start>[0]) {
  const r = await start(options);
  running.push(r);
  return r;
}
afterEach(async () => { while (running.length) await running.pop()!.close(); });

const png = async (file: string) => {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
};
const json = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
const byLabel = (boxes: any[], label: string) => boxes.find((b) => b.label === label);

/** Opens a sheet and returns the app and its boxes. */
async function openSheet(sheet: string, flags = {}) {
  const out = path.join(tmpDir(), 'out');
  const app = await up({ dir: out });
  const { status, json: r } = await app.post('/api/sheet/open', sheetBody(sheet, flags));
  expect(status).toBe(200);
  return { app, out, boxes: r.boxes as any[], width: r.width as number, height: r.height as number };
}

describe('open a parts folder (criteria 1-3)', () => {
  it('1: the CLI listens on port 5174 within 5 s and lists every PNG with a badge', async () => {
    const dir = copyFixture();
    const t0 = Date.now();
    const child = spawn('node', [path.join(ROOT, 'packages/fix-ui/bin/fix-ui.mjs'), dir], { stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      let out = '';
      await new Promise<void>((resolve, reject) => {
        child.stdout.on('data', (d) => { out += d; if (out.includes('http://localhost:5174/')) resolve(); });
        child.on('exit', () => reject(new Error('exited early: ' + out)));
        setTimeout(() => reject(new Error('no listen in 5 s')), 5000);
      });
      expect(Date.now() - t0).toBeLessThanOrEqual(5000);
      const { parts } = await (await fetch('http://localhost:5174/api/parts')).json() as any;
      const pngs = fs.readdirSync(FIXTURE).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)).sort();
      expect(pngs.length).toBe(10);
      expect(parts.map((p: any) => p.id).sort()).toEqual(pngs);
      for (const p of parts) expect(typeof p.passed).toBe('boolean');
    } finally {
      child.kill();
    }
  });

  it('1: a folder with boxes.json and no parts.json lists PNGs and skips *.orig.png', async () => {
    const dir = copyFixture();
    expect(fs.existsSync(path.join(dir, 'parts.json'))).toBe(false);
    fs.copyFileSync(path.join(dir, 'nose.png'), path.join(dir, 'nose.orig.png'));
    const app = await up({ dir });
    const { parts } = await app.get('/api/parts');
    expect(parts.length).toBe(10); // nose.orig.png is skipped
    expect(parts.some((p: any) => p.id === 'nose.orig')).toBe(false);
    expect(parts.find((p: any) => p.id === 'hair_back').label).toBe('unknown');
    expect(fs.existsSync(path.join(dir, 'checks.json'))).toBe(false); // reading writes nothing
  });

  it('2: sheet 1 body shows edge-touch with 285 px', async () => {
    const dir = path.join(tmpDir(), 'parts');
    partsDetect(SHEET1, dir);
    const app = await up({ dir });
    const { parts } = await app.get('/api/parts');
    const body = parts.find((p: any) => p.id === 'body');
    expect(body.passed).toBe(false);
    const f = body.failures.find((x: any) => x.rule === 'edge-touch');
    expect(f.measured).toBe(285);
    expect(f.limit).toBe(0);
    expect(f.message).toContain('285');
  });

  it('3: a part with no failure has no failure rows and passes', async () => {
    const dir = path.join(tmpDir(), 'parts');
    partsDetect(SHEET1, dir);
    const app = await up({ dir });
    const { parts } = await app.get('/api/parts');
    const nose = parts.find((p: any) => p.id === 'nose');
    expect(nose.passed).toBe(true);
    expect(nose.failures).toEqual([]);
  });

  it('serves the PNG of a part and rejects ids outside the folder', async () => {
    const dir = copyFixture();
    const app = await up({ dir });
    const res = await fetch(app.base + '/api/part/nose.png');
    expect(Buffer.from(await res.arrayBuffer()).equals(fs.readFileSync(path.join(dir, 'nose.png')))).toBe(true);
    expect((await fetch(app.base + '/api/part/..%2Fboxes.png')).status).toBe(404);
    expect((await fetch(app.base + '/api/part/nothing.png')).status).toBe(404);
  });

  it('uses checks.json when it is fresh and re-checks when a PNG is newer', async () => {
    const dir = path.join(tmpDir(), 'parts');
    partsDetect(SHEET1, dir);
    const fake = [...json(path.join(dir, 'parts.json'))].map((p: any) => ({ id: p.id, label: p.label, passed: false, failures: [{ rule: 'edge-touch', message: 'x', measured: 1, limit: 0 }] }));
    fs.writeFileSync(path.join(dir, 'checks.json'), JSON.stringify(fake));
    const app = await up({ dir });
    expect((await app.get('/api/parts')).parts.every((p: any) => !p.passed)).toBe(true);
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(dir, 'nose.png'), later, later);
    expect((await app.get('/api/parts')).parts.find((p: any) => p.id === 'nose').passed).toBe(true);
  });
});

describe('open a whole sheet (criteria 4-10)', () => {
  it('4: sheet 1 opens 8 boxes with label and confidence', async () => {
    const { boxes } = await openSheet(SHEET1);
    expect(boxes.map((b) => b.label).sort()).toEqual(['body', 'brow', 'eyewhite', 'face', 'iris', 'mouth_interior', 'mouth_keyed', 'nose']);
    for (const b of boxes) { expect(typeof b.confidence).toBe('number'); expect(b.bbox.width).toBeGreaterThan(0); }
  });

  it('4: sheet 2 opens 10 boxes and one unknown under 0.5', async () => {
    const { boxes } = await openSheet(SHEET2);
    expect(boxes.length).toBe(10);
    expect(byLabel(boxes, 'hair_front')).toBeTruthy();
    const unknown = boxes.filter((b) => b.label === 'unknown');
    expect(unknown.length).toBe(1);
    expect(unknown[0].confidence).toBeLessThan(0.5);
    expect(boxes.filter((b) => b.confidence < 0.5).length).toBe(1);
  });

  it('4: CLI sheet mode opens the sheet at start', async () => {
    const out = path.join(tmpDir(), 'out');
    const app = await up({ sheetPath: SHEET1, dir: out });
    const state = await app.get('/api/state');
    expect(state.view).toBe('sheet');
    expect((await app.get('/api/sheet')).boxes.length).toBe(8);
  });

  it('5: relabel changes only the label in parts.json', async () => {
    const { app, out, boxes } = await openSheet(SHEET2);
    const ref = path.join(tmpDir(), 'ref');
    partsDetect(SHEET2, ref);
    const unknown = byLabel(boxes, 'unknown');
    const r = await app.post('/api/sheet/continue', { outDir: out, edits: [{ op: 'relabel', id: unknown.id, label: 'brow' }] });
    expect(r.status).toBe(200);
    const before = json(path.join(ref, 'parts.json')), after = json(path.join(out, 'parts.json'));
    expect(after.length).toBe(before.length);
    const i = before.findIndex((p: any) => p.id === unknown.id);
    expect(after[i].label).toBe('brow');
    after[i].label = before[i].label;
    expect(after).toEqual(before);
    for (const p of before) expect(fs.readFileSync(path.join(out, `${p.id}.png`)).equals(fs.readFileSync(path.join(ref, `${p.id}.png`)))).toBe(true);
  });

  it('6: drop gives 9 entries and writes no PNG for the dropped part', async () => {
    const { app, out, boxes } = await openSheet(SHEET2);
    const unknown = byLabel(boxes, 'unknown');
    await app.post('/api/sheet/continue', { outDir: out, edits: [{ op: 'drop', id: unknown.id }] });
    const parts = json(path.join(out, 'parts.json'));
    expect(parts.length).toBe(9);
    expect(parts.some((p: any) => p.id === unknown.id)).toBe(false);
    expect(fs.existsSync(path.join(out, `${unknown.id}.png`))).toBe(false);
    expect(fs.readdirSync(out).filter((f) => f.endsWith('.png')).length).toBe(9);
  });

  it('7: merge iris and eyewhite gives the union box, pasted pixels, one PNG, and 6 unchanged entries', async () => {
    const { app, out, boxes } = await openSheet(SHEET1);
    const ref = path.join(tmpDir(), 'ref');
    partsDetect(SHEET1, ref);
    const iris = byLabel(boxes, 'iris'), eye = byLabel(boxes, 'eyewhite');
    await app.post('/api/sheet/continue', { outDir: out, edits: [{ op: 'merge', ids: [iris.id, eye.id] }] });
    const parts = json(path.join(out, 'parts.json')), refParts = json(path.join(ref, 'parts.json'));
    expect(parts.length).toBe(7);
    const big = iris.area > eye.area ? iris : eye;
    const merged = parts.find((p: any) => p.id === big.id);
    const x0 = Math.min(iris.bbox.x, eye.bbox.x), y0 = Math.min(iris.bbox.y, eye.bbox.y);
    const x1 = Math.max(iris.bbox.x + iris.bbox.width, eye.bbox.x + eye.bbox.width), y1 = Math.max(iris.bbox.y + iris.bbox.height, eye.bbox.y + eye.bbox.height);
    expect(merged.bbox).toEqual({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
    expect(merged.label).toBe(big.label);
    expect(fs.existsSync(path.join(out, `${(big === iris ? eye : iris).id}.png`))).toBe(false);
    // Expected pixels: the two reference crops pasted at sheet positions.
    const m = await png(path.join(out, `${big.id}.png`));
    expect([m.w, m.h]).toEqual([x1 - x0, y1 - y0]);
    const want = Buffer.alloc(m.w * m.h * 4);
    for (const piece of [eye, iris]) {
      const c = await png(path.join(ref, `${piece.id}.png`));
      for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
        const s = (y * c.w + x) * 4;
        if (c.data[s + 3] === 0) continue;
        c.data.copy(want, ((y + piece.bbox.y - y0) * m.w + x + piece.bbox.x - x0) * 4, s, s + 4);
      }
    }
    expect(Buffer.compare(m.data, want)).toBe(0);
    let touched = 0;
    for (let i = 3; i < want.length; i += 4) if (want[i]) touched++;
    expect(touched).toBeGreaterThan(0);
    // The other 6 entries and PNGs are unchanged.
    for (const p of refParts.filter((p: any) => p.id !== iris.id && p.id !== eye.id)) {
      expect(parts.find((q: any) => q.id === p.id)).toEqual(p);
      expect(fs.readFileSync(path.join(out, `${p.id}.png`)).equals(fs.readFileSync(path.join(ref, `${p.id}.png`)))).toBe(true);
    }
  });

  it('8: box edit writes a 50x40 PNG equal to the sheet region and sets bbox', async () => {
    const { app, out, boxes } = await openSheet(SHEET1);
    const target = byLabel(boxes, 'nose');
    const r = await app.post('/api/sheet/continue', { outDir: out, edits: [{ op: 'box', id: target.id, bbox: { x: 100, y: 100, width: 50, height: 40 } }] });
    expect(r.status).toBe(200);
    const entry = json(path.join(out, 'parts.json')).find((p: any) => p.id === target.id);
    expect(entry.bbox).toEqual({ x: 100, y: 100, width: 50, height: 40 });
    const got = await png(path.join(out, `${target.id}.png`));
    expect([got.w, got.h]).toEqual([50, 40]);
    const region = await sharp(SHEET1).extract({ left: 100, top: 100, width: 50, height: 40 }).ensureAlpha().raw().toBuffer();
    expect(Buffer.compare(got.data, region)).toBe(0);
  });

  it('8: a box outside the sheet or with a fraction is rejected and writes nothing', async () => {
    const { app, out, boxes } = await openSheet(SHEET1);
    for (const bbox of [{ x: 1000, y: 0, width: 50, height: 40 }, { x: 1.5, y: 0, width: 50, height: 40 }, { x: 0, y: 0, width: 0, height: 5 }]) {
      const r = await app.post('/api/sheet/continue', { outDir: out, edits: [{ op: 'box', id: boxes[0].id, bbox }] });
      expect(r.status).toBe(400);
    }
    expect(fs.existsSync(out)).toBe(false);
  });

  it('9: Continue with no edits is byte-identical to parts detect', async () => {
    const { app, out } = await openSheet(SHEET2);
    const ref = path.join(tmpDir(), 'ref');
    partsDetect(SHEET2, ref);
    await app.post('/api/sheet/continue', { outDir: out, edits: [] });
    const a = readAll(out), b = readAll(ref);
    for (const [name, bytes] of b) expect(a.get(name)?.equals(bytes), name).toBe(true);
    expect([...a.keys()].filter((k) => !b.has(k))).toEqual(['checks.json']);
  });

  it('9: Continue with the clean-interior flag is byte-identical to parts detect with that flag', async () => {
    const { app, out } = await openSheet(SHEET1, { cleanMouthInterior: true });
    const ref = path.join(tmpDir(), 'ref');
    partsDetect(SHEET1, ref, '--clean-mouth-interior');
    await app.post('/api/sheet/continue', { outDir: out, edits: [] });
    for (const [name, bytes] of readAll(ref)) expect(fs.readFileSync(path.join(out, name)).equals(bytes), name).toBe(true);
  });

  it('9: with edits, only the edited entries and PNGs differ', async () => {
    const { app, out, boxes } = await openSheet(SHEET1);
    const ref = path.join(tmpDir(), 'ref');
    partsDetect(SHEET1, ref);
    const nose = byLabel(boxes, 'nose');
    await app.post('/api/sheet/continue', { outDir: out, edits: [{ op: 'relabel', id: nose.id, label: 'unknown' }, { op: 'box', id: byLabel(boxes, 'brow').id, bbox: { x: 100, y: 100, width: 50, height: 40 } }] });
    const a = json(path.join(out, 'parts.json')), b = json(path.join(ref, 'parts.json'));
    const changed = b.filter((p: any, i: number) => JSON.stringify(p) !== JSON.stringify(a[i])).map((p: any) => p.id).sort();
    expect(changed).toEqual(['brow', 'nose']);
    for (const p of b) {
      const same = fs.readFileSync(path.join(out, `${p.id}.png`)).equals(fs.readFileSync(path.join(ref, `${p.id}.png`)));
      expect(same, p.id).toBe(p.id !== 'brow');
    }
  });

  it('10: trim mouth flicks gives a mouth_keyed PNG byte-identical to parts detect --trim-mouth-flicks', async () => {
    const plain = path.join(tmpDir(), 'plain');
    partsDetect(SHEET1, plain);
    const ref = path.join(tmpDir(), 'ref');
    partsDetect(SHEET1, ref, '--trim-mouth-flicks');
    const { app, out } = await openSheet(SHEET1, { trimMouthFlicks: true });
    await app.post('/api/sheet/continue', { outDir: out, edits: [] });
    const got = fs.readFileSync(path.join(out, 'mouth_keyed.png'));
    expect(got.equals(fs.readFileSync(path.join(ref, 'mouth_keyed.png')))).toBe(true);
    expect(got.equals(fs.readFileSync(path.join(plain, 'mouth_keyed.png')))).toBe(false); // the flag changes the crop
  });

  it('Continue runs parts check and writes checks.json that shows the body failure', async () => {
    const { app, out } = await openSheet(SHEET1);
    const r = await app.post('/api/sheet/continue', { outDir: out, edits: [] });
    expect(r.json.parts.find((p: any) => p.id === 'body').failures[0].measured).toBe(285);
    expect(json(path.join(out, 'checks.json')).length).toBe(8);
  });

  it('Continue refuses a folder that already has parts.json unless overwrite is true', async () => {
    const { app, out } = await openSheet(SHEET1);
    expect((await app.post('/api/sheet/continue', { outDir: out, edits: [] })).status).toBe(200);
    expect((await app.post('/api/sheet/continue', { outDir: out, edits: [] })).status).toBe(409);
    expect((await app.post('/api/sheet/continue', { outDir: out, edits: [], overwrite: true })).status).toBe(200);
  });

  it('rejects data that is not an image', async () => {
    const app = await up({ dir: path.join(tmpDir(), 'o') });
    const r = await app.post('/api/sheet/open', { data: Buffer.from('not an image').toString('base64') });
    expect(r.status).toBe(400);
  });

  it('exposes the ten labels via the parts package', async () => {
    const { LABELS } = await import('../../parts/src/index.js');
    expect(LABELS.length).toBe(10);
  });
});
