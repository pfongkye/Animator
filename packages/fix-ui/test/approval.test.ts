// Spec criteria 23 to 30 (approval and known problems) and the check of approved.json against packages/animate parseApproved.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyWaivers, checkProblems, parseApproved } from '../../animate/src/report.js';
import { failingParts, readAll, start } from './helpers.js';
import { open, selectPart, useBrowser } from './ui.js';

useBrowser();

const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const approvedFile = (dir: string) => path.join(dir, 'approved.json');
const checksOf = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8')) as { id: string; passed: boolean; failures: { rule: string; measured: number; limit: number; message: string }[] }[];

describe('approval API (criteria 24 to 27, 29, 30)', () => {
  it('GET /api/approval lists the failures with the plain sentences, none approved yet', async () => {
    const app = await start({ dir: failingParts(2) });
    try {
      const r = await app.get('/api/approval');
      expect(r.approved).toBeNull();
      expect(r.failures.map((f: any) => `${f.part}/${f.rule}`)).toEqual(['mouth_keyed/mouth-corners', 'body/edge-touch']);
      const body = r.failures[1];
      expect([body.measured, body.limit]).toEqual([285, 0]);
      expect(body.whatYouWillSee).toBe('The body ends in a cut-off edge at the bottom.');
      expect(body.plain).toBe('This part runs off the edge of the picture, so some of it is missing.');
    } finally { await app.close(); }
  });

  it('a missing, empty or blank reason is refused with 400 and nothing is written', async () => {
    const dir = failingParts(2);
    const app = await start({ dir });
    try {
      for (const reasons of [undefined, {}, { 'body/edge-touch': '', 'mouth_keyed/mouth-corners': 'ok' }, { 'body/edge-touch': '   \n', 'mouth_keyed/mouth-corners': 'ok' }, { 'body/edge-touch': 'ok' }, { 'body/edge-touch': 5, 'mouth_keyed/mouth-corners': 'ok' }]) {
        const r = await app.post('/api/approve', { reasons });
        expect(r.status).toBe(400);
      }
      expect(fs.existsSync(approvedFile(dir))).toBe(false);
    } finally { await app.close(); }
  });

  it('27: approved.json has approvedAt, one sha256 per part PNG, the layout sha256 and waived equal to checks.json', async () => {
    const dir = failingParts(2, true);
    const app = await start({ dir });
    try {
      const r = await app.post('/api/approve', { reasons: { 'body/edge-touch': '  The film cuts the body off at the bottom.  ', 'mouth_keyed/mouth-corners': 'Ticks are hidden by the line.' } });
      expect(r.status).toBe(200);
      const file = JSON.parse(fs.readFileSync(approvedFile(dir), 'utf8'));
      expect(file).toEqual(r.json.approved);
      expect(new Date(file.approvedAt).toISOString()).toBe(file.approvedAt);
      const pngs = fs.readdirSync(dir).filter((f) => f.endsWith('.png') && !f.endsWith('.orig.png')).sort();
      expect(Object.keys(file.parts).sort()).toEqual(pngs);
      expect(pngs.length).toBe(8);
      for (const f of pngs) expect(file.parts[f]).toBe(sha(path.join(dir, f)));
      expect(file.layout).toBe(sha(path.join(dir, '..', 'layout.json')));
      const failures = checksOf(dir).flatMap((c) => c.failures.map((f) => ({ part: c.id, ...f })));
      expect(file.waived).toHaveLength(2);
      for (const w of file.waived) {
        expect(Object.keys(w).sort()).toEqual(['limit', 'measured', 'part', 'reason', 'rule', 'waivedAt']);
        const f = failures.find((x) => x.part === w.part && x.rule === w.rule)!;
        expect([w.measured, w.limit]).toEqual([f.measured, f.limit]);
        expect(new Date(w.waivedAt).toISOString()).toBe(w.waivedAt);
      }
      expect(file.waived.find((w: any) => w.part === 'body').reason).toBe('The film cuts the body off at the bottom.');
      expect(fs.existsSync(`${approvedFile(dir)}.tmp`)).toBe(false);
    } finally { await app.close(); }
  });

  it('animate parseApproved reads the file the server wrote, and the waiver matches the animate problem by part and rule', async () => {
    const dir = failingParts(1);
    const app = await start({ dir });
    try {
      await app.post('/api/approve', { reasons: { 'body/edge-touch': 'cut by design' } });
      const waivers = parseApproved(JSON.parse(fs.readFileSync(approvedFile(dir), 'utf8')));
      expect(waivers).toEqual([{ part: 'body', rule: 'edge-touch', reason: 'cut by design' }]);
      // animate names parts by checks.json id ('body'), the same as the part id here.
      const problems = applyWaivers(checkProblems(checksOf(dir)), waivers);
      expect(problems.map((p) => [p.part, p.rule, p.waived?.reason])).toEqual([['body', 'edge-touch', 'cut by design']]);
    } finally { await app.close(); }
  });

  it('29: with no failures, approval needs no reason and writes waived []', async () => {
    const dir = failingParts(0);
    const app = await start({ dir });
    try {
      expect((await app.get('/api/approval')).failures).toEqual([]);
      const r = await app.post('/api/approve', {});
      expect(r.status).toBe(200);
      const file = JSON.parse(fs.readFileSync(approvedFile(dir), 'utf8'));
      expect(file.waived).toEqual([]);
      expect(Object.keys(file.parts)).toHaveLength(8);
      expect(parseApproved(file)).toEqual([]);
    } finally { await app.close(); }
  });

  it('30: saving any part, or accepting a proposal, deletes approved.json', async () => {
    const dir = failingParts(1);
    const app = await start({ dir });
    try {
      const png = fs.readFileSync(path.join(dir, 'nose.png')).toString('base64');
      await app.post('/api/approve', { reasons: { 'body/edge-touch': 'ok' } });
      expect(fs.existsSync(approvedFile(dir))).toBe(true);
      expect((await app.post('/api/part/nose/save', { data: png })).status).toBe(200);
      expect(fs.existsSync(approvedFile(dir))).toBe(false);
      expect((await app.get('/api/approval')).approved).toBeNull();
      // Accept of a proposal goes through the same write.
      await app.post('/api/approve', { reasons: { 'body/edge-touch': 'ok' } });
      const prev = await app.post('/api/proposal/preview', { part: 'body', rule: 'edge-touch', prompt: 'draw the body' });
      expect(prev.status).toBe(200);
      expect((await app.post('/api/proposal/accept', { id: prev.json.id })).status).toBe(200);
      expect(fs.existsSync(approvedFile(dir))).toBe(false);
    } finally { await app.close(); }
  });

  it('a failed save keeps approved.json', async () => {
    const dir = failingParts(1);
    const app = await start({ dir });
    try {
      await app.post('/api/approve', { reasons: { 'body/edge-touch': 'ok' } });
      const before = readAll(dir);
      expect((await app.post('/api/part/nose/save', { data: 'not a png' })).status).toBe(400);
      expect(fs.existsSync(approvedFile(dir))).toBe(true);
      expect(readAll(dir).get('approved.json')).toEqual(before.get('approved.json'));
    } finally { await app.close(); }
  });
});

describe('approval UI (criteria 23 to 28, 30)', () => {
  const bodyOnly = (page: any) => page.waitForSelector('[data-testid=known-problem-row][data-part=body]');

  it('23 and 24: disabled with no or a blank reason; button texts for 1, 2 and 0 failures', async () => {
    const page = await open({ dir: failingParts(1) });
    await bodyOnly(page);
    const btn = page.locator('[data-testid=approve]');
    expect(await btn.isDisabled()).toBe(true);
    await page.fill('[data-testid=reason][data-part=body]', '   ');
    expect(await btn.isDisabled()).toBe(true);
    await page.fill('[data-testid=reason][data-part=body]', '');
    expect(await btn.isDisabled()).toBe(true);
    await page.fill('[data-testid=reason][data-part=body]', 'cut by design');
    expect(await btn.isDisabled()).toBe(false);
    expect(await btn.innerText()).toBe('Approve with 1 known problem');

    const two = await open({ dir: failingParts(2) });
    await two.waitForSelector('[data-testid=known-problem-row][data-part=mouth_keyed]');
    expect(await two.locator('[data-testid=approve]').innerText()).toBe('Approve with 2 known problems');
    await two.fill('[data-testid=reason][data-part=body]', 'a');
    expect(await two.locator('[data-testid=approve]').isDisabled()).toBe(true); // one reason of two
    await two.fill('[data-testid=reason][data-part=mouth_keyed]', 'b');
    expect(await two.locator('[data-testid=approve]').isDisabled()).toBe(false);

    const none = await open({ dir: failingParts(0) });
    await none.waitForSelector('[data-testid=approve]');
    expect(await none.locator('[data-testid=approve]').innerText()).toBe('Approve');
    expect(await none.locator('[data-testid=approve]').isDisabled()).toBe(false);
    expect(await none.locator('[data-testid=known-problems-panel]').count()).toBe(0);
  });

  it('25: the Known problems panel lists part, rule, measured, limit, reason and the sentences', async () => {
    const page = await open({ dir: failingParts(1) });
    await bodyOnly(page);
    await page.fill('[data-testid=reason][data-part=body]', 'cut by design');
    const row = page.locator('[data-testid=known-problem-row][data-part=body]');
    const text = await row.innerText();
    expect(text).toContain('body: edge-touch');
    expect(text).toContain('measured 285, limit 0');
    expect(await row.locator('[data-testid=reason]').inputValue()).toBe('cut by design');
    expect(await row.locator('[data-testid=plain]').innerText()).toBe('This part runs off the edge of the picture, so some of it is missing.');
    expect(await row.locator('[data-testid=what-you-will-see]').innerText()).toBe('What you will see: The body ends in a cut-off edge at the bottom.');
  });

  it('26, 27, 28: confirmation lists 1 row, Go back writes nothing, confirm writes, markers show and survive a reload', async () => {
    const dir = failingParts(1);
    const page = await open({ dir });
    await bodyOnly(page);
    await page.fill('[data-testid=reason][data-part=body]', 'cut by design');
    await page.click('[data-testid=approve]');
    await page.waitForSelector('[data-testid=confirmation]');
    expect(await page.locator('[data-testid=confirm-row]').count()).toBe(1);
    expect(await page.locator('[data-testid=confirm-row]').innerText()).toContain('body: edge-touch');
    expect(await page.locator('[data-testid=confirm-approve]').innerText()).toBe('Approve with 1 known problem');
    await page.click('[data-testid=go-back]');
    expect(await page.locator('[data-testid=confirmation]').count()).toBe(0);
    expect(fs.existsSync(approvedFile(dir))).toBe(false);
    expect(await page.locator('[data-testid=reason][data-part=body]').inputValue()).toBe('cut by design');

    await page.click('[data-testid=approve]');
    await page.click('[data-testid=confirm-approve]');
    await page.waitForSelector('[data-testid=approved-summary]');
    expect(fs.existsSync(approvedFile(dir))).toBe(true);
    expect(JSON.parse(fs.readFileSync(approvedFile(dir), 'utf8')).waived[0].reason).toBe('cut by design');

    const markers = async (p: any) => ({
      body: await p.locator('[data-testid=part-row][data-id=body] [data-testid=known-problem-marker]').allInnerTexts(),
      nose: await p.locator('[data-testid=part-row][data-id=nose] [data-testid=known-problem-marker]').count(),
      preview: await p.locator('[data-testid=preview-known-problem][data-part=body]').innerText(),
      previewOther: await p.locator('[data-testid=preview-known-problem]:not([data-part=body])').count(),
      title: await p.locator('[data-testid=part-row][data-id=body] [data-testid=known-problem-marker]').getAttribute('title'),
    });
    const m = await markers(page);
    expect(m.body).toEqual(['known problem']);
    expect(m.nose).toBe(0);
    expect(m.preview).toContain('known problem');
    expect(m.previewOther).toBe(0);
    expect(m.title).toBe('cut by design');
    await page.reload();
    await page.waitForSelector('body[data-ready="1"]');
    await page.waitForSelector('[data-testid=approved-summary]');
    expect(await markers(page)).toEqual(m);
    expect(page.errors).toEqual([]);
  });

  it('29: with no failures, Approve writes approved.json at once, waived is [] and no marker shows', async () => {
    const dir = failingParts(0);
    const page = await open({ dir });
    await page.click('[data-testid=approve]');
    await page.waitForSelector('[data-testid=approved-summary]');
    expect(await page.locator('[data-testid=confirmation]').count()).toBe(0);
    expect(JSON.parse(fs.readFileSync(approvedFile(dir), 'utf8')).waived).toEqual([]);
    expect(await page.locator('[data-testid=known-problem-marker]').count()).toBe(0);
    expect(await page.innerText('body')).not.toContain('known problem');
  });

  it('30: saving a part in the editor after approval deletes approved.json and the markers', async () => {
    const dir = failingParts(1);
    const page = await open({ dir });
    await bodyOnly(page);
    await page.fill('[data-testid=reason][data-part=body]', 'cut by design');
    await page.click('[data-testid=approve]');
    await page.click('[data-testid=confirm-approve]');
    await page.waitForSelector('[data-testid=known-problem-marker]');
    await selectPart(page, 'nose');
    await page.keyboard.press('b');
    const { dragPixels } = await import('./ui.js');
    await dragPixels(page, [[10, 10], [20, 20]]);
    await page.click('[data-testid=save]');
    await page.waitForSelector('[data-testid=known-problems-panel]');
    expect(fs.existsSync(approvedFile(dir))).toBe(false);
    expect(await page.locator('[data-testid=known-problem-marker]').count()).toBe(0);
    expect(await page.locator('[data-testid=approved-summary]').count()).toBe(0);
  });
});
