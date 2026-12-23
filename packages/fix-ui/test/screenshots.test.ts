import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { StubRedraw } from '../../parts/src/redraw/redraw.js';
import { copyFixture, failingParts, partsDetect, SHEET1, SHEET2, tmpDir } from './helpers.js';
import { dragPixels, expectScreenshot, open, selectPart, setColour, state, useBrowser, at } from './ui.js';

useBrowser();

describe('screenshots at 1280x800 (criterion 31, three states of PR A)', () => {
  it('default: a parts folder with nothing selected', async () => {
    const page = await open({ dir: copyFixture() });
    expect(await page.locator('[data-testid=part-row]').count()).toBe(10);
    expect(await page.locator('[data-testid=badge]').count()).toBe(10);
    await expectScreenshot(page, 'default');
    expect(page.errors).toEqual([]);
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
    expect(page.errors).toEqual([]);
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
    expect(page.errors).toEqual([]);
  });
});

describe('screenshots at 1280x800 (criterion 31, PR B states)', () => {
  it('editing: face with the toolbar, mirror on and a mirrored stroke', async () => {
    const page = await open({ dir: copyFixture() });
    await selectPart(page, 'face');
    await setColour(page, '#e53935');
    await page.fill('[data-testid=opt-size]', '14');
    await page.locator('[data-testid=opt-size]').dispatchEvent('change');
    await page.evaluate(() => (document.activeElement as HTMLElement).blur()); // shortcuts do not reach a number field
    await page.keyboard.press('m');
    await page.keyboard.press('b');
    await dragPixels(page, [[70, 250], [100, 290], [150, 310], [190, 312]]);
    const s = await state(page);
    expect([s.tool, s.mirror, s.undoSteps, s.brush.size]).toEqual(['paint', true, 1, 14]);
    await page.mouse.move(1000, 700); // keep the pointer off the canvas
    await expectScreenshot(page, 'editing');
    expect(page.errors).toEqual([]);
  });

  it('selection active: eyewhite with a wand selection and a lasso added', async () => {
    const page = await open({ dir: copyFixture() });
    await selectPart(page, 'eyewhite');
    await page.keyboard.press('w');
    const c = await at(page, 90, 64);
    await page.mouse.click(c.x, c.y);
    expect((await state(page)).selected).toBeGreaterThan(1000);
    await page.keyboard.press('l');
    await dragPixels(page, [[5, 5], [60, 8], [50, 40], [8, 30], [5, 5]], ['Shift']);
    const s = await state(page);
    expect([s.tool, s.undoSteps]).toEqual(['lasso', 0]);
    await page.mouse.move(1000, 700);
    await expectScreenshot(page, 'selection-active');
    expect(page.errors).toEqual([]);
  });

  it('a save that changes a check: sheet 1 body, unsaved erase then saved', async () => {
    const dir = path.join(tmpDir(), 'parts');
    partsDetect(SHEET1, dir);
    const page = await open({ dir });
    await selectPart(page, 'body');
    const edges = (await page.locator('[data-testid=overlay-edges]').innerText()).match(/edge: ([a-z, ]+) \(/)![1].split(', ');
    const [w, h] = (await state(page)).size!;
    await page.keyboard.press('e');
    await page.fill('[data-testid=opt-size]', '12');
    await page.locator('[data-testid=opt-size]').dispatchEvent('change');
    const line: Record<string, [number, number][]> = {
      top: [[0, 0], [w - 1, 0]], bottom: [[0, h - 1], [w - 1, h - 1]], left: [[0, 0], [0, h - 1]], right: [[w - 1, 0], [w - 1, h - 1]],
    };
    for (const e of edges) await dragPixels(page, line[e]);
    await page.mouse.move(1000, 700);
    expect(await page.locator('[data-testid=part-row][data-id=body] [data-testid=badge]').innerText()).toBe('fail');
    expect(await page.locator('[data-testid=unsaved]').count()).toBe(1);
    await expectScreenshot(page, 'save-changes-check-before');
    await page.click('[data-testid=save]');
    await page.waitForSelector('[data-testid=no-failures]');
    await page.mouse.move(1000, 700);
    expect(await page.locator('[data-testid=part-row][data-id=body] [data-testid=badge]').innerText()).toBe('pass');
    expect(fs.existsSync(path.join(dir, 'body.orig.png'))).toBe(true);
    await expectScreenshot(page, 'save-changes-check-after');
    expect(page.errors).toEqual([]);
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

  it('10b: Continue is disabled while a flag change detects the sheet again (the cause of the flaky test 10)', async () => {
    const out = path.join(tmpDir(), 'out');
    const page = await open({});
    await page.setInputFiles('#sheet-file', SHEET1);
    await page.waitForSelector('[data-testid=box-row]');
    await page.fill('[data-testid=out-dir]', out);
    // Hold back the answer of the second detection. On a loaded machine detection is this slow.
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/api/sheet/open', async (route) => { await held; await route.continue(); });
    await page.check('#flag-trim');
    await page.waitForFunction(() => (document.querySelector('[data-testid=continue]') as HTMLButtonElement).disabled);
    expect(await page.locator('#status').innerText()).toBe('Detecting parts...');
    release();
    await page.waitForFunction(() => !(document.querySelector('[data-testid=continue]') as HTMLButtonElement).disabled);
    await page.click('[data-testid=continue]');
    await page.waitForSelector('[data-testid=part-row]');
    const ref = path.join(tmpDir(), 'ref');
    partsDetect(SHEET1, ref, '--trim-mouth-flicks');
    expect(fs.readFileSync(path.join(out, 'mouth_keyed.png')).equals(fs.readFileSync(path.join(ref, 'mouth_keyed.png')))).toBe(true);
  });

  it('keeps the slot for the approval bar and shows the AI-guided panel when the toggle is on', async () => {
    const page = await open({ dir: copyFixture() });
    expect(await page.locator('#ai-slot[data-slot="ai-guided-and-approval"] [data-testid=approval-bar]').count()).toBe(1);
    expect(await page.locator('[data-testid=ai-panel]').isVisible()).toBe(false);
    await page.check('[data-testid=ai-toggle]');
    expect(await page.locator('[data-testid=ai-panel]').isVisible()).toBe(true);
  });

});

describe('screenshots at 1280x800 (criterion 31, PR C states)', () => {
  /** Sheet 1 after `parts detect`. */
  function sheet1(): string { const dir = path.join(tmpDir(), 'parts'); partsDetect(SHEET1, dir); return dir; }

  it('ai-proposal: sheet 1 mouth-corners, trim-mouth-flicks, before and after', async () => {
    const page = await open({ dir: sheet1(), redraw: new StubRedraw() });
    await page.check('[data-testid=ai-toggle]');
    await page.locator('[data-testid=part-row][data-id=mouth_keyed]').click();
    await page.waitForSelector('[data-testid=proposal][data-rule=mouth-corners] [data-testid=after]');
    expect(await page.locator('[data-testid=after-result]').innerText()).toContain('measured 4.9');
    await page.mouse.move(1000, 760);
    await expectScreenshot(page, 'ai-proposal');
    expect(page.errors).toEqual([]);
  });

  it('ai-proposal-redraw: sheet 1 body edge-touch, redraw prompt and the recorded drawing from StubRedraw', async () => {
    const page = await open({ dir: sheet1(), redraw: new StubRedraw() });
    await page.check('[data-testid=ai-toggle]');
    await page.locator('[data-testid=part-row][data-id=body]').click();
    await page.locator('[data-testid=preview]').click();
    await page.waitForSelector('[data-testid=proposal][data-rule=edge-touch] [data-testid=after]');
    await page.mouse.move(1000, 760);
    await expectScreenshot(page, 'ai-proposal-redraw');
    expect(page.errors).toEqual([]);
  });
});

describe('screenshots at 1280x800 (criterion 31, PR C2 states)', () => {
  const type = async (page: any, part: string, text: string) => page.fill(`[data-testid=reason][data-part=${part}]`, text);

  it('known-problems-panel: sheet 1 body edge-touch and mouth-corners with typed reasons, before approval', async () => {
    const page = await open({ dir: failingParts(2) });
    await page.locator('[data-testid=part-row][data-id=body]').click();
    await page.waitForSelector('[data-testid=known-problem-row][data-part=body]');
    await type(page, 'body', 'The film shows the body from the chest up.');
    await type(page, 'mouth_keyed', 'The ticks sit under the line art.');
    await page.mouse.move(1000, 30);
    await expectScreenshot(page, 'known-problems-panel');
    expect(page.errors).toEqual([]);
  });

  it('confirmation: the dialog lists the 2 rows', async () => {
    const page = await open({ dir: failingParts(2) });
    await page.waitForSelector('[data-testid=known-problem-row][data-part=body]');
    await type(page, 'body', 'The film shows the body from the chest up.');
    await type(page, 'mouth_keyed', 'The ticks sit under the line art.');
    await page.click('[data-testid=approve]');
    await page.waitForSelector('[data-testid=confirm-row]');
    expect(await page.locator('[data-testid=confirm-row]').count()).toBe(2);
    await page.mouse.move(1000, 30);
    await expectScreenshot(page, 'confirmation');
    expect(page.errors).toEqual([]);
  });

  it('approved-no-problems: all checks pass and the folder is approved', async () => {
    const page = await open({ dir: failingParts(0) });
    await page.click('[data-testid=approve]');
    await page.waitForSelector('[data-testid=approved-summary]');
    await page.mouse.move(1000, 30);
    expect(await page.locator('[data-testid=known-problem-marker]').count()).toBe(0);
    await page.evaluate(() => { for (const el of document.querySelectorAll('[data-testid=approved-summary] p')) el.textContent = '2025-01-01T00:00:00.000Z. Time fixed for the screenshot.'; });
    await expectScreenshot(page, 'approved-no-problems');
    expect(page.errors).toEqual([]);
  });

  it('approved-known-problems: markers on the parts list and the composed preview panel', async () => {
    const page = await open({ dir: failingParts(2) });
    await page.locator('[data-testid=part-row][data-id=body]').click();
    await page.waitForSelector('[data-testid=known-problem-row][data-part=body]');
    await type(page, 'body', 'The film shows the body from the chest up.');
    await type(page, 'mouth_keyed', 'The ticks sit under the line art.');
    await page.click('[data-testid=approve]');
    await page.click('[data-testid=confirm-approve]');
    await page.waitForSelector('[data-testid=approved-summary]');
    expect(await page.locator('[data-testid=part-row] [data-testid=known-problem-marker]').count()).toBe(2);
    await page.mouse.move(1000, 30);
    await page.evaluate(() => { for (const el of document.querySelectorAll('[data-testid=approved-summary] p.note')) el.textContent = '2025-01-01T00:00:00.000Z. Time fixed for the screenshot.'; });
    await expectScreenshot(page, 'approved-known-problems');
    expect(page.errors).toEqual([]);
  });
});
