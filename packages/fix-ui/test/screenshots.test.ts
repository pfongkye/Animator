import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import type { Browser, Page } from 'playwright-core';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launch } from './browser.js';
import { copyFixture, partsDetect, SHEET1, SHEET2, start, tmpDir, type Running } from './helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASELINES = path.join(here, 'screenshots');
const ACTUAL = path.join(BASELINES, '__actual__');
/** Most pixels that may differ, as a share of the image. Chosen by the spec: 0.1 %. */
const LIMIT = 0.001;
const UPDATE = process.env.UPDATE_SNAPSHOTS === '1';

let browser: Browser;
const apps: Running[] = [];

beforeAll(async () => {
  await build({ root: path.join(here, '..', 'src'), configFile: path.join(here, '..', 'vite.config.ts'), logLevel: 'silent' });
  browser = await launch();
});
afterAll(async () => {
  await browser?.close();
  for (const a of apps) await a.close();
});

async function open(options: Parameters<typeof start>[0]): Promise<Page> {
  const app = await start(options);
  apps.push(app);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(app.base);
  await page.waitForSelector('body[data-ready="1"]');
  (page as Page & { errors: string[] }).errors = errors;
  return page;
}

/** Number of pixels whose RGBA differs, or -1 when the sizes differ. */
function diffPixels(a: PNG, b: PNG): number {
  if (a.width !== b.width || a.height !== b.height) return -1;
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++;
  }
  return n;
}

async function expectScreenshot(page: Page, name: string): Promise<void> {
  const shot = await page.screenshot({ animations: 'disabled', caret: 'hide' });
  const actual = PNG.sync.read(shot);
  expect([actual.width, actual.height]).toEqual([1280, 800]);
  const file = path.join(BASELINES, `${name}.png`);
  if (UPDATE || !fs.existsSync(file)) {
    if (!UPDATE) throw new Error(`no baseline ${file}. Run with UPDATE_SNAPSHOTS=1 to create it.`);
    fs.mkdirSync(BASELINES, { recursive: true });
    fs.writeFileSync(file, shot);
    return;
  }
  const n = diffPixels(PNG.sync.read(fs.readFileSync(file)), actual);
  if (n < 0 || n / (1280 * 800) > LIMIT) {
    fs.mkdirSync(ACTUAL, { recursive: true });
    fs.writeFileSync(path.join(ACTUAL, `${name}.png`), shot);
  }
  expect(n, `${name}: differing pixels (limit ${Math.floor(LIMIT * 1280 * 800)})`).toBeGreaterThanOrEqual(0);
  expect(n / (1280 * 800)).toBeLessThanOrEqual(LIMIT);
}

describe('screenshots at 1280x800 (criterion 31, three states of PR A)', () => {
  it('default: a parts folder with nothing selected', async () => {
    const page = await open({ dir: copyFixture() });
    expect(await page.locator('[data-testid=part-row]').count()).toBe(10);
    expect(await page.locator('[data-testid=badge]').count()).toBe(10);
    await expectScreenshot(page, 'default');
    expect((page as any).errors).toEqual([]);
  });

  it('sheet with detected boxes: sheet 2 with the unknown box selected', async () => {
    const out = path.join(tmpDir(), 'out');
    const page = await open({});
    await page.setInputFiles('#sheet-file', SHEET2);
    await page.waitForSelector('[data-testid=box-row]');
    expect(await page.locator('[data-testid=box-row]').count()).toBe(10);
    await page.locator('[data-testid=box-row]', { hasText: '(unknown)' }).click();
    await page.waitForSelector('[data-testid=check-mark]');
    expect(await page.locator('[data-testid=label-select]').inputValue()).toBe('unknown');
    await expectScreenshot(page, 'sheet-with-boxes');
    expect((page as any).errors).toEqual([]);
  });

  it('failing part: sheet 1 body with the edge-touch overlay', async () => {
    const dir = path.join(tmpDir(), 'parts');
    partsDetect(SHEET1, dir);
    const page = await open({ dir });
    await page.locator('[data-testid=part-row][data-id=body]').click();
    await page.waitForSelector('[data-testid=failure-row][data-rule=edge-touch]');
    expect(await page.locator('[data-testid=failure-row]').count()).toBe(1);
    const row = await page.locator('[data-testid=failure-row]').innerText();
    expect(row).toContain('measured 285, limit 0');
    expect(await page.locator('[data-testid=overlay-edges]').innerText()).toMatch(/Touching edge: .*\(285 px\)/);
    await expectScreenshot(page, 'failing-part');
    expect((page as any).errors).toEqual([]);
  });
});

describe('UI behaviour', () => {
  it('3: a part with no failure shows no failure rows and a pass badge', async () => {
    const dir = path.join(tmpDir(), 'parts');
    partsDetect(SHEET1, dir);
    const page = await open({ dir });
    await page.locator('[data-testid=part-row][data-id=nose]').click();
    await page.waitForSelector('[data-testid=no-failures]');
    expect(await page.locator('[data-testid=failure-row]').count()).toBe(0);
    expect(await page.locator('[data-testid=part-row][data-id=nose] [data-testid=badge]').innerText()).toBe('pass');
  });

  it('4-8: opens a sheet, relabels, drops, merges and edits a box, then Continue lists the parts', async () => {
    const out = path.join(tmpDir(), 'out');
    const page = await open({});
    await page.setInputFiles('#sheet-file', SHEET1);
    await page.waitForSelector('[data-testid=box-row]');
    await page.fill('[data-testid=out-dir]', out);
    expect(await page.locator('[data-testid=box-row]').count()).toBe(8);
    const rows = page.locator('[data-testid=box-row]');
    // relabel nose -> unknown
    await rows.filter({ hasText: '(nose)' }).click();
    await page.selectOption('[data-testid=label-select]', 'unknown');
    // box edit brow
    await rows.filter({ hasText: '(brow)' }).click();
    for (const [k, v] of [['x', 100], ['y', 100], ['width', 50], ['height', 40]] as const) {
      await page.fill(`[data-testid=box-${k}]`, String(v));
      await page.locator(`[data-testid=box-${k}]`).dispatchEvent('change');
    }
    // merge iris + eyewhite
    await rows.filter({ hasText: '(iris)' }).click();
    await rows.filter({ hasText: '(eyewhite)' }).click({ modifiers: ['Shift'] });
    await page.click('[data-testid=merge]');
    await expect.poll(() => rows.count()).toBe(7);
    // drop body
    await rows.filter({ hasText: '(body)' }).click();
    await page.click('[data-testid=drop]');
    expect(await rows.count()).toBe(6);
    await page.click('[data-testid=continue]');
    await page.waitForSelector('[data-testid=part-row]');
    expect(await page.locator('[data-testid=part-row]').count()).toBe(6);
    const parts = JSON.parse(fs.readFileSync(path.join(out, 'parts.json'), 'utf8'));
    expect(parts.find((p: any) => p.id === 'nose').label).toBe('unknown');
    expect(parts.find((p: any) => p.id === 'brow').bbox).toEqual({ x: 100, y: 100, width: 50, height: 40 });
    expect(parts.some((p: any) => p.id === 'body')).toBe(false);
    expect(fs.existsSync(path.join(out, 'body.png'))).toBe(false);
  });

  it('review 5: after a box edit, merge keeps on screen the same part Continue writes', async () => {
    const out = path.join(tmpDir(), 'out');
    const page = await open({});
    await page.setInputFiles('#sheet-file', SHEET1);
    await page.waitForSelector('[data-testid=box-row]');
    await page.fill('[data-testid=out-dir]', out);
    const rows = page.locator('[data-testid=box-row]');
    const sheet = await (await fetch(page.url() + 'api/sheet')).json() as any;
    const iris = sheet.boxes.find((b: any) => b.label === 'iris'), eye = sheet.boxes.find((b: any) => b.label === 'eyewhite');
    expect(eye.area).toBeGreaterThan(iris.area); // before the edit the eyewhite is the larger piece
    // Make the iris box far larger than the eyewhite: the iris becomes the keeper.
    await rows.filter({ hasText: '(iris)' }).click();
    for (const [k, v] of [['x', 0], ['y', 0], ['width', 900], ['height', 900]] as const) {
      await page.fill(`[data-testid=box-${k}]`, String(v));
      await page.locator(`[data-testid=box-${k}]`).dispatchEvent('change');
    }
    await rows.filter({ hasText: '(iris)' }).click();
    await rows.filter({ hasText: '(eyewhite)' }).click({ modifiers: ['Shift'] });
    await page.click('[data-testid=merge]');
    await expect.poll(() => rows.count()).toBe(7);
    const shown = await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));
    expect(shown).toContain(iris.id);
    expect(shown).not.toContain(eye.id);
    await page.click('[data-testid=continue]');
    await page.waitForSelector('[data-testid=part-row]');
    const parts = JSON.parse(fs.readFileSync(path.join(out, 'parts.json'), 'utf8'));
    expect(parts.map((p: any) => p.id).sort()).toEqual([...shown].sort());
  });

  it('10: the trim flag checkbox is off by default and changes mouth_keyed', async () => {
    const out = path.join(tmpDir(), 'out');
    const page = await open({});
    expect(await page.locator('#flag-trim').isChecked()).toBe(false);
    expect(await page.locator('#flag-clean').isChecked()).toBe(false);
    await page.setInputFiles('#sheet-file', SHEET1);
    await page.waitForSelector('[data-testid=box-row]');
    await page.fill('[data-testid=out-dir]', out);
    await page.check('#flag-trim');
    await page.waitForFunction(() => (document.getElementById('flag-trim') as HTMLInputElement).checked);
    await page.click('[data-testid=continue]');
    await page.waitForSelector('[data-testid=part-row]');
    const ref = path.join(tmpDir(), 'ref');
    partsDetect(SHEET1, ref, '--trim-mouth-flicks');
    expect(fs.readFileSync(path.join(out, 'mouth_keyed.png')).equals(fs.readFileSync(path.join(ref, 'mouth_keyed.png')))).toBe(true);
  });

  it('keeps an empty slot for the AI-guided panel', async () => {
    const page = await open({ dir: copyFixture() });
    expect(await page.locator('#ai-slot[data-slot="ai-guided-and-approval"]').isVisible()).toBe(true);
  });
});
