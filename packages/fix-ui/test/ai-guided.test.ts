// AI-guided mode, criteria 20 to 22: API and UI. StubRedraw is injected, no test calls the Gemini API.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectPartsWithCrops } from '../../parts/src/detect.js';
import { loadPng } from '../../parts/src/check-dir.js';
import { measureRule } from '../../parts/src/checks.js';
import { RECORDED_DIR, StubRedraw } from '../../parts/src/redraw/redraw.js';
import { plainText } from '../../parts/src/redraw/rules-text.js';
import { partsDetect, readAll, SHEET1, start, tmpDir } from './helpers.js';
import { open, useBrowser } from './ui.js';

useBrowser();

/** Sheet 1 after `parts detect`, once per file. Each test copies it. */
let detected: string | undefined;
function sheet1Parts(): string {
  detected ??= (() => { const d = path.join(tmpDir(), 'detected'); partsDetect(SHEET1, d); return d; })();
  const copy = path.join(tmpDir(), 'parts');
  fs.cpSync(detected, copy, { recursive: true });
  return copy;
}
const checksOf = (dir: string, id: string) => JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8')).find((c: any) => c.id === id);
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const sameFolder = (a: Map<string, Buffer>, b: Map<string, Buffer>) => [...a.keys()].join() === [...b.keys()].join() && [...a].every(([k, v]) => v.equals(b.get(k)!));

describe('criterion 20: mouth-corners of sheet 1, pixel fix trim-mouth-flicks', () => {
  it('API: proposal, real before and after, Accept writes a part that measures 4.9 %', async () => {
    const dir = sheet1Parts();
    const app = await start({ dir, redraw: new StubRedraw() });
    try {
      const r = await app.get('/api/proposals?part=mouth_keyed');
      expect(r.proposals).toHaveLength(1);
      const p = r.proposals[0];
      expect([p.rule, p.kind, p.measured, p.limit]).toEqual(['mouth-corners', 'pixel-fix', 11.1, 5]);
      expect(p.plain).toBe(plainText('mouth-corners'));
      expect(p.fix).toEqual({ name: 'trim-mouth-flicks', params: { scale: 1 } });
      const pv = await app.post('/api/proposal/preview', { part: 'mouth_keyed', rule: 'mouth-corners', params: { scale: 1 } });
      expect(pv.status).toBe(200);
      expect(pv.json.measuredAfter).toBe(4.9);
      expect(pv.json.passed).toBe(true);
      const files = readAll(dir);
      expect(files.get('mouth_keyed.png')!.equals(fs.readFileSync(path.join(detected!, 'mouth_keyed.png')))).toBe(true); // preview wrote nothing
      expect(fs.existsSync(path.join(dir, 'mouth_keyed.orig.png'))).toBe(false);

      const acc = await app.post('/api/proposal/accept', { id: pv.json.id });
      expect(acc.status).toBe(200);
      const written = fs.readFileSync(path.join(dir, 'mouth_keyed.png'));
      expect(written.equals(Buffer.from(pv.json.after, 'base64'))).toBe(true);
      expect(fs.readFileSync(path.join(dir, 'mouth_keyed.orig.png')).equals(files.get('mouth_keyed.png')!)).toBe(true);
      // checks.json lists failures only. The part passes, so it has no mouth-corners entry. The rule measures 4.9 on the written file.
      expect(checksOf(dir, 'mouth_keyed')).toMatchObject({ passed: true, failures: [] });
      const img = await loadPng(path.join(dir, 'mouth_keyed.png'));
      expect(measureRule({ id: 'mouth_keyed', label: 'mouth_keyed', ...img }, 'mouth-corners')).toBe(4.9);
      expect(acc.json.parts.find((q: any) => q.id === 'mouth_keyed').passed).toBe(true);
      expect(acc.json.pipeline.steps.map((s: any) => s.name)).toEqual(['check', 'fix', 'place', 'compose', 'check-composed']);
    } finally { await app.close(); }
  });

  it('API: Edit changes the fix scale, a bad scale is refused, a part with no such failure is 404', async () => {
    const app = await start({ dir: sheet1Parts(), redraw: new StubRedraw() });
    try {
      const a = await app.post('/api/proposal/preview', { part: 'mouth_keyed', rule: 'mouth-corners', params: { scale: 1 } });
      const b = await app.post('/api/proposal/preview', { part: 'mouth_keyed', rule: 'mouth-corners', params: { scale: 2 } });
      expect(b.status).toBe(200);
      expect(b.json.after).not.toBe(a.json.after);
      expect((await app.post('/api/proposal/preview', { part: 'mouth_keyed', rule: 'mouth-corners', params: { scale: 9 } })).status).toBe(400);
      expect((await app.post('/api/proposal/preview', { part: 'face', rule: 'mouth-corners', params: {} })).status).toBe(404);
      expect((await app.post('/api/proposal/accept', { id: 'nope' })).status).toBe(404);
    } finally { await app.close(); }
  });

  it('UI: sentence, proposal, before and after, Accept turns the badge to pass', async () => {
    const dir = sheet1Parts();
    const page = await open({ dir, redraw: new StubRedraw() });
    await page.check('[data-testid=ai-toggle]');
    await page.locator('[data-testid=part-row][data-id=mouth_keyed]').click();
    const card = page.locator('[data-testid=proposal][data-rule=mouth-corners]');
    await card.waitFor();
    expect(await card.locator('[data-testid=plain]').innerText()).toBe(plainText('mouth-corners'));
    expect(await card.locator('[data-testid=proposal-text]').innerText()).toContain('trim-mouth-flicks');
    expect(await card.locator('[data-testid=measured]').innerText()).toBe('measured 11.1, limit 5');
    await card.locator('[data-testid=after]').waitFor();
    expect(await card.locator('[data-testid=before]').isVisible()).toBe(true);
    expect(await card.locator('[data-testid=after-result]').innerText()).toContain('measured 4.9');
    await card.locator('[data-testid=accept]').click();
    await page.waitForFunction(() => document.querySelector('[data-testid=part-row][data-id=mouth_keyed] [data-testid=badge]')?.textContent === 'pass');
    expect(await page.locator('[data-testid=no-failures]').isVisible()).toBe(true);
    expect(checksOf(dir, 'mouth_keyed').passed).toBe(true);
    expect(page.errors).toEqual([]);
  });
});

describe('criterion 21: body edge-touch, redraw prompt, StubRedraw, Reject', () => {
  it('API: redraw proposal, after is the recorded drawing, preview and reject leave every file byte-identical', async () => {
    const dir = sheet1Parts();
    const stub = new StubRedraw();
    const app = await start({ dir, redraw: stub });
    try {
      const before = readAll(dir);
      const r = await app.get('/api/proposals?part=body');
      const p = r.proposals[0];
      expect([p.rule, p.kind, p.measured, p.limit]).toEqual(['edge-touch', 'redraw', 285, 0]);
      expect(p.plain).toBe('This part runs off the edge of the picture, so some of it is missing.');
      expect(p.whatYouWillSee).toBe('The body ends in a cut-off edge at the bottom.');
      expect(p.prompt).toContain('#FF00FF');
      expect(p.prompt).toContain('No pixel of the drawing may touch the border');
      const pv = await app.post('/api/proposal/preview', { part: 'body', rule: 'edge-touch', prompt: p.prompt });
      expect(pv.status).toBe(200);
      expect(stub.calls).toHaveLength(1);
      expect(stub.calls[0]).toMatchObject({ partId: 'body', prompt: p.prompt });
      expect(fs.existsSync(stub.calls[0].referencePath)).toBe(true);
      // Redraw returned the recorded PNG. The after image is that drawing cut from its magenta background, like `parts detect` does.
      const recorded = fs.readFileSync(path.join(RECORDED_DIR, 'body.png'));
      const cut = await detectPartsWithCrops(recorded);
      const body = cut.crops.sort((a, b) => b.width * b.height - a.width * a.height)[0];
      const afterFile = path.join(tmpDir(), 'after.png');
      fs.writeFileSync(afterFile, Buffer.from(pv.json.after, 'base64'));
      const after = await loadPng(afterFile);
      expect([after.width, after.height]).toEqual([body.width, body.height]);
      expect(Buffer.from(after.rgba).equals(Buffer.from(body.rgba))).toBe(true);
      expect(pv.json.measuredAfter).toBe(0);
      expect(pv.json.passed).toBe(true);
      // Reject is client only: nothing was sent, nothing changed.
      expect(sameFolder(before, readAll(dir))).toBe(true);
      expect(sha(Buffer.concat([...readAll(dir).values()]))).toBe(sha(Buffer.concat([...before.values()]))); // one hash of the whole folder
    } finally { await app.close(); }
  });

  it('API: Accept of the redraw writes the after image, keeps the original and the body passes', async () => {
    const dir = sheet1Parts();
    const app = await start({ dir, redraw: new StubRedraw() });
    try {
      const old = fs.readFileSync(path.join(dir, 'body.png'));
      const pv = await app.post('/api/proposal/preview', { part: 'body', rule: 'edge-touch', prompt: 'p' });
      expect((await app.post('/api/proposal/accept', { id: pv.json.id })).status).toBe(200);
      expect(fs.readFileSync(path.join(dir, 'body.png')).equals(Buffer.from(pv.json.after, 'base64'))).toBe(true);
      expect(fs.readFileSync(path.join(dir, 'body.orig.png')).equals(old)).toBe(true);
      expect(checksOf(dir, 'body')).toMatchObject({ passed: true, failures: [] });
      expect((await app.post('/api/proposal/accept', { id: pv.json.id })).status).toBe(404); // a preview is used once
    } finally { await app.close(); }
  });

  it('UI: prompt shown, Draw it shows the recorded drawing, Reject changes no file', async () => {
    const dir = sheet1Parts();
    const stub = new StubRedraw();
    const page = await open({ dir, redraw: stub });
    const before = readAll(dir);
    await page.check('[data-testid=ai-toggle]');
    await page.locator('[data-testid=part-row][data-id=body]').click();
    const card = page.locator('[data-testid=proposal][data-rule=edge-touch]');
    await card.waitFor();
    expect(await card.locator('[data-testid=prompt-text]').innerText()).toContain('#FF00FF');
    expect(await card.locator('[data-testid=after]').count()).toBe(0);
    expect(stub.calls).toHaveLength(0); // no redraw before the novice asks
    await card.locator('[data-testid=preview]').click();
    await card.locator('[data-testid=after]').waitFor();
    expect(stub.calls).toHaveLength(1);
    expect(await card.locator('[data-testid=after-result]').innerText()).toContain('All checks pass');
    await card.locator('[data-testid=reject]').click();
    expect(await card.locator('[data-testid=after]').count()).toBe(0);
    expect(sameFolder(before, readAll(dir))).toBe(true);
    expect(page.errors).toEqual([]);
  });
});

describe('criterion 22: Edit changes the prompt that Redraw.redraw receives', () => {
  it('API: the prompt of the client reaches Redraw.redraw unchanged', async () => {
    const stub = new StubRedraw();
    const app = await start({ dir: sheet1Parts(), redraw: stub });
    try {
      const text = 'My own prompt.\nLine two: wide margins, #FF00FF.';
      expect((await app.post('/api/proposal/preview', { part: 'body', rule: 'edge-touch', prompt: text })).status).toBe(200);
      expect(stub.calls.map((c) => c.prompt)).toEqual([text]);
      expect((await app.post('/api/proposal/preview', { part: 'body', rule: 'edge-touch', prompt: '  ' })).status).toBe(400);
      expect(stub.calls).toHaveLength(1);
    } finally { await app.close(); }
  });

  it('UI: Edit shows a textarea, the edited text is what Redraw.redraw receives', async () => {
    const stub = new StubRedraw();
    const page = await open({ dir: sheet1Parts(), redraw: stub });
    await page.check('[data-testid=ai-toggle]');
    await page.locator('[data-testid=part-row][data-id=body]').click();
    const card = page.locator('[data-testid=proposal][data-rule=edge-touch]');
    await card.locator('[data-testid=edit]').click();
    const original = await card.locator('[data-testid=prompt-edit]').inputValue();
    expect(original).toContain('#FF00FF');
    const edited = `${original}\nDraw a short tail on the right.`;
    await card.locator('[data-testid=prompt-edit]').fill(edited);
    await card.locator('[data-testid=preview]').click();
    await card.locator('[data-testid=after]').waitFor();
    expect(stub.calls.map((c) => c.prompt)).toEqual([edited]);
    expect(edited).not.toBe(original);
  });
});
