// Helpers shared by the browser tests: open the app in Chromium and compare screenshots with baselines.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, expect } from 'vitest';
import { launch } from './browser.js';
import { start, type Running } from './helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const BASELINES = path.join(here, 'screenshots');
const ACTUAL = path.join(BASELINES, '__actual__');
/** Most pixels that may differ, as a share of the image. Chosen by the spec: 0.1 %. */
export const LIMIT = 0.001;
export const UPDATE = process.env.UPDATE_SNAPSHOTS === '1';

let browser: Browser;
const apps: Running[] = [];

/** Call once at the top of a test file. Launches Chromium before the tests and closes it and the servers after. The front end is built once by test/global-setup.ts. */
export function useBrowser(): void {
  beforeAll(async () => { browser = await launch(); });
  afterAll(async () => {
    await browser?.close();
    for (const a of apps) await a.close();
  });
}

export type AppPage = Page & { errors: string[] };

export async function open(options: Parameters<typeof start>[0]): Promise<AppPage> {
  const app = await start(options);
  apps.push(app);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }) as AppPage;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(app.base);
  await page.waitForSelector('body[data-ready="1"]');
  page.errors = errors;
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

export async function expectScreenshot(page: Page, name: string): Promise<void> {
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

// ---------- editor helpers (use the window.__fixui test hook) ----------
export interface EditorState {
  part: string | null; tool: string; mirror: boolean; composed: boolean; preview: boolean; zoom: number; grid: boolean; colour: number[];
  brush: { size: number; hardness: number; opacity: number }; tolerance: number; refOn: boolean; refOpacity: number; selected: number;
  undoSteps: number; redoSteps: number; dirty: boolean; panX: number; panY: number; size: [number, number] | null;
}

export const state = (page: Page): Promise<EditorState> => page.evaluate(() => (window as any).__fixui.state());
/** Exact RGBA bytes of the part on screen. */
export const pixels = async (page: Page): Promise<Buffer> => Buffer.from(await page.evaluate(() => (window as any).__fixui.pixels()), 'base64');
/** Page position of the centre of image pixel (x, y), rounded to whole CSS px (Chromium truncates fractional mouse positions). */
export const at = async (page: Page, x: number, y: number): Promise<{ x: number; y: number }> => {
  const p = await page.evaluate(([px, py]) => (window as any).__fixui.screenOf(px, py), [x, y]);
  return { x: Math.round(p.x), y: Math.round(p.y) };
};

export async function selectPart(page: Page, id: string): Promise<void> {
  await page.locator(`[data-testid=part-row][data-id=${id}]`).click();
  await page.waitForFunction((want) => (window as any).__fixui.state().part === want, id);
}

/** Mouse drag through image pixels. */
export async function dragPixels(page: Page, points: [number, number][], modifiers: string[] = []): Promise<void> {
  for (const m of modifiers) await page.keyboard.down(m);
  const first = await at(page, ...points[0]);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const p of points.slice(1)) { const q = await at(page, ...p); await page.mouse.move(q.x, q.y, { steps: 4 }); }
  await page.mouse.up();
  for (const m of modifiers.reverse()) await page.keyboard.up(m);
}

export async function setColour(page: Page, hex: string): Promise<void> {
  await page.locator('[data-testid=opt-colour]').fill(hex);
}
