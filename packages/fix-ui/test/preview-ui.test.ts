// Layout editor and composed preview in the browser (criteria 18 and 19 through the UI), with and without Iki.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LAB_DIR } from '../server/app.js';
import { ikiInstalled } from '../server/iki.js';
import { copyCharacter, tmpDir } from './helpers.js';
import { dragPixels, expectScreenshot, open, selectPart, state, useBrowser, type AppPage } from './ui.js';

useBrowser();

const hasIki = ikiInstalled(LAB_DIR);
const withIki = hasIki ? it : it.skip.bind(it);
const MISSING_IKI = path.join(tmpDir(), 'no-lab');
const NO_IKI_TEXT = 'Iki not installed, no composed preview';

async function setField(page: AppPage, id: string, value: string): Promise<void> {
  const el = page.locator(`[data-testid="${id}"]`);
  await el.fill(value);
}

async function openLayout(page: AppPage): Promise<void> {
  if (!(await page.locator('[data-testid=layout-editor]').evaluate((e: HTMLDetailsElement) => e.open))) await page.locator('[data-testid=layout-editor] summary').click();
}

const statusText = (page: AppPage) => page.locator('[data-testid=preview-status]').innerText();

describe('layout editor and preview with Iki', () => {
  withIki('w 320 shows lip-ticks 7.2 % as a failure row, w 200 shows 0 % ok, V shows the composed picture', async () => {
    const { parts, root } = copyCharacter();
    const page = await open({ dir: parts });
    await selectPart(page, 'face');
    expect(await statusText(page)).toBe('no composed preview yet');
    await openLayout(page);
    expect(await page.locator('[data-testid="mouth_inner.w"]').inputValue()).toBe('218');
    expect(await page.locator('[data-testid=layout-save]').isDisabled()).toBe(true);

    await setField(page, 'mouth_inner.w', '320');
    expect(await page.locator('[data-testid=layout-save]').isDisabled()).toBe(false);
    await page.click('[data-testid=layout-save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=preview-status]')?.textContent === 'Composed preview updated');
    expect(JSON.parse(fs.readFileSync(path.join(root, 'layout.json'), 'utf8')).layout.mouth_inner.w).toBe(320);
    const row = page.locator('[data-testid=composed-row][data-rule=lip-ticks]');
    expect(await row.innerText()).toContain('measured 7.2, limit 1');
    expect(await page.locator('[data-testid=composed-row][data-rule=chin-v]').count()).toBe(1);
    expect(await page.locator('[data-testid=layout-save]').isDisabled()).toBe(true);
    await page.keyboard.press('v');
    await page.waitForFunction(() => (window as any).__fixui.state().composed && (window as any).__fixui.state().preview);
    await page.locator('[data-testid=preview-panel]').evaluate((e) => e.scrollIntoView());
    await expectScreenshot(page, 'preview-with-iki');

    await setField(page, 'mouth_inner.w', '200');
    await page.click('[data-testid=layout-save]');
    await page.waitForSelector('[data-testid=composed-ok][data-rule=lip-ticks]');
    expect(await page.locator('[data-testid=composed-ok][data-rule=lip-ticks] [data-testid=composed-measured]').innerText()).toBe('measured 0, limit 1');
    expect(await page.locator('[data-testid=composed-row][data-rule=lip-ticks]').count()).toBe(0);
    expect(page.errors).toEqual([]);
  });

  withIki('saving a part edit updates the preview and the step list; Update preview runs the steps on request', async () => {
    const { parts } = copyCharacter();
    const page = await open({ dir: parts });
    await selectPart(page, 'nose');
    await page.keyboard.press('b');
    await dragPixels(page, [[2, 2], [8, 2]]);
    const t0 = Date.now();
    await page.click('[data-testid=save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=preview-status]')?.textContent === 'Composed preview updated');
    expect((Date.now() - t0) / 1000).toBeLessThan(30);
    const steps = await page.locator('[data-testid=step]').evaluateAll((l) => l.map((e) => `${(e as HTMLElement).dataset.step}:${(e as HTMLElement).dataset.status}`));
    expect(steps).toEqual(['check:run', 'fix:skipped', 'place:skipped', 'compose:run', 'check-composed:run']);
    await page.click('[data-testid=update-preview]');
    await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('[data-testid=update-preview]')!.disabled);
    expect(await statusText(page)).toBe('Composed preview updated');
    expect(page.errors).toEqual([]);
  });

  it('shows the error of a rejected layout value and keeps the file', async () => {
    const { parts, root } = copyCharacter();
    const before = fs.readFileSync(path.join(root, 'layout.json'), 'utf8');
    const page = await open({ dir: parts, ikiRoot: MISSING_IKI });
    await selectPart(page, 'face');
    await openLayout(page);
    await setField(page, 'mouth_inner.w', '0');
    await page.click('[data-testid=layout-save]');
    await page.waitForFunction(() => document.querySelector('[data-testid=layout-error]')?.textContent !== '');
    expect(await page.locator('[data-testid=layout-error]').innerText()).toBe('mouth_inner.w must be greater than 0');
    expect(fs.readFileSync(path.join(root, 'layout.json'), 'utf8')).toBe(before);
  });

  it('layout editor screenshot', async () => {
    const { parts } = copyCharacter();
    const page = await open({ dir: parts, ikiRoot: MISSING_IKI });
    await selectPart(page, 'face');
    await openLayout(page);
    await setField(page, 'mouth_inner.w', '320');
    await page.locator('[data-testid="mouth_inner.w"]').scrollIntoViewIfNeeded();
    await expectScreenshot(page, 'layout-editor');
    expect(page.errors).toEqual([]);
  });
});

describe('without Iki', () => {
  it('shows the exact text on load and after a save, keeps the save, updates checks.json, no server error', async () => {
    const { parts, root } = copyCharacter();
    const layoutBefore = fs.readFileSync(path.join(root, 'layout.json'));
    const page = await open({ dir: parts, ikiRoot: MISSING_IKI });
    await selectPart(page, 'nose');
    expect(await statusText(page)).toBe(NO_IKI_TEXT);
    await page.keyboard.press('b');
    await dragPixels(page, [[40, 40], [50, 40]]);
    await page.click('[data-testid=save]');
    await page.waitForFunction(() => !(window as any).__fixui.state().dirty);
    await page.waitForFunction(() => document.querySelector('[data-testid=step][data-step=check]'));
    expect(await statusText(page)).toBe(NO_IKI_TEXT);
    expect(await page.locator('[data-testid=composed-row]').count()).toBe(0);
    const steps = await page.locator('[data-testid=step]').evaluateAll((l) => l.map((e) => `${(e as HTMLElement).dataset.step}:${(e as HTMLElement).dataset.status}`));
    expect(steps).toEqual(['check:run', 'fix:skipped', 'place:skipped', 'compose:skipped', 'check-composed:skipped']);
    expect(fs.existsSync(path.join(parts, 'checks.json'))).toBe(true);
    expect(fs.existsSync(path.join(parts, 'nose.orig.png'))).toBe(true);
    expect(fs.readFileSync(path.join(root, 'layout.json')).equals(layoutBefore)).toBe(true);
    await page.keyboard.press('v');
    expect((await state(page)).composed).toBe(true);
    expect((await state(page)).preview).toBe(false);
    await page.locator('[data-testid=preview-panel]').evaluate((e) => e.scrollIntoView());
    await expectScreenshot(page, 'preview-without-iki');
    expect(page.errors).toEqual([]);
  });
});
