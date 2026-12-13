// Edit tools in the browser (criteria 11 to 17 through the UI): undo, selection limits, pan, zoom grid, eyedropper,
// shortcuts, reference overlay, save.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { copyFixture, partsDetect, SHEET1, tmpDir } from './helpers.js';
import { at, dragPixels, open, pixels, selectPart, setColour, state, useBrowser, type AppPage } from './ui.js';

useBrowser();

async function openPart(id: string, dir = copyFixture()): Promise<{ page: AppPage; dir: string }> {
  const page = await open({ dir });
  await selectPart(page, id);
  return { page, dir };
}

describe('tool defaults and shortcuts', () => {
  it('starts with the defaults of the spec table', async () => {
    const { page } = await openPart('nose');
    const s = await state(page);
    expect(s.brush).toEqual({ size: 8, hardness: 100, opacity: 100 });
    expect(s.tolerance).toBe(32);
    expect([s.mirror, s.composed, s.refOn, s.refOpacity]).toEqual([false, false, false, 50]);
    expect(s.selected).toBe(0);
    expect(await page.locator('[data-testid=opt-size]').inputValue()).toBe('8');
    expect(await page.locator('[data-testid=opt-ref-opacity]').inputValue()).toBe('50');
    // default zoom is fit: the part fills the panel, so zoom is above 100 % for a small part
    expect(s.zoom).toBeGreaterThan(100);
    expect(page.errors).toEqual([]);
  });

  it('R L W B E G I choose the tool, M toggles mirror, V toggles the view, [ and ] change the brush size', async () => {
    const { page } = await openPart('nose');
    for (const [key, tool] of [['r', 'rect'], ['l', 'lasso'], ['w', 'wand'], ['b', 'paint'], ['e', 'erase'], ['g', 'bucket'], ['i', 'eyedropper']] as const) {
      await page.keyboard.press(key);
      expect((await state(page)).tool, key).toBe(tool);
      expect(await page.locator(`[data-testid=tool-${tool}]`).getAttribute('class')).toContain('on');
    }
    await page.keyboard.press('m');
    expect((await state(page)).mirror).toBe(true);
    await page.keyboard.press('m');
    expect((await state(page)).mirror).toBe(false);
    await page.keyboard.press('v');
    expect((await state(page)).composed).toBe(true);
    expect(await page.locator('[data-testid=tool-status]').innerText()).toContain('Composed view');
    await page.keyboard.press('v');
    expect((await state(page)).composed).toBe(false);
    await page.keyboard.press(']');
    expect((await state(page)).brush.size).toBe(12);
    await page.keyboard.press('[');
    await page.keyboard.press('[');
    expect((await state(page)).brush.size).toBe(7);
    for (let i = 0; i < 20; i++) await page.keyboard.press('[');
    expect((await state(page)).brush.size).toBe(1);
    for (let i = 0; i < 30; i++) await page.keyboard.press(']');
    expect((await state(page)).brush.size).toBe(64);
  });

  it('keeps the part pixels while no tool is used', async () => {
    const { page, dir } = await openPart('nose');
    const png = await (await import('sharp')).default(path.join(dir, 'nose.png')).ensureAlpha().raw().toBuffer();
    expect((await pixels(page)).equals(png)).toBe(true);
  });
});

describe('11: erase then undo restores the canvas pixels', () => {
  it('erase, undo, redo', async () => {
    const { page } = await openPart('face');
    const original = await pixels(page);
    await page.keyboard.press('e');
    await dragPixels(page, [[150, 200], [250, 220], [250, 300]]);
    const erased = await pixels(page);
    expect(erased.equals(original)).toBe(false);
    expect((await state(page)).undoSteps).toBe(1);
    await page.keyboard.press('Control+z');
    expect((await pixels(page)).equals(original)).toBe(true);
    await page.keyboard.press('Control+Shift+z');
    expect((await pixels(page)).equals(erased)).toBe(true);
    await page.click('[data-testid=undo]');
    expect((await pixels(page)).equals(original)).toBe(true);
    expect(page.errors).toEqual([]);
  });
});

describe('12: a selection limits a paint stroke in the browser', () => {
  it('rectangle selection, stroke across its edge', async () => {
    const { page } = await openPart('face');
    const before = await pixels(page);
    const [w] = (await state(page)).size!;
    await page.keyboard.press('r');
    await dragPixels(page, [[100, 100], [250, 250]]);
    expect((await state(page)).selected).toBe(151 * 151);
    await setColour(page, '#ff00ff');
    await page.keyboard.press('b');
    await dragPixels(page, [[20, 175], [380, 175]]);
    const after = await pixels(page);
    let inside = 0;
    for (let y = 0; y < 399; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const differs = !before.subarray(i, i + 4).equals(after.subarray(i, i + 4));
      const sel = x >= 100 && x <= 250 && y >= 100 && y <= 250;
      if (!sel) expect(differs, `pixel ${x},${y} outside`).toBe(false);
      else if (differs) inside++;
    }
    expect(inside).toBeGreaterThan(300);
    // selection change is not a history step: one stroke, one step
    expect((await state(page)).undoSteps).toBe(1);
    await page.keyboard.press('Escape');
    expect((await state(page)).selected).toBe(0);
    expect((await state(page)).undoSteps).toBe(1);
  });

  it('lasso and wand selections', async () => {
    const { page } = await openPart('eyewhite');
    await page.keyboard.press('l');
    await dragPixels(page, [[20, 20], [150, 30], [140, 100], [30, 90], [20, 20]]);
    expect((await state(page)).selected).toBeGreaterThan(5000);
    await page.keyboard.press('Escape');
    await page.keyboard.press('w');
    const c = await at(page, 90, 64);
    await page.mouse.click(c.x, c.y);
    const one = (await state(page)).selected;
    expect(one).toBeGreaterThan(1000);
    // Alt subtracts, Shift adds
    await page.keyboard.down('Alt');
    await page.mouse.click(c.x, c.y);
    await page.keyboard.up('Alt');
    expect((await state(page)).selected).toBe(0);
  });

  it('arrow keys move a selection as one step, drag moves it too', async () => {
    const { page } = await openPart('face');
    const before = await pixels(page);
    await page.keyboard.press('r');
    await dragPixels(page, [[150, 150], [250, 250]]);
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    expect((await state(page)).undoSteps).toBe(1);
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    expect((await pixels(page)).equals(before)).toBe(true);
    await page.keyboard.press('Control+Shift+z');
    // drag inside the selection
    const s0 = (await state(page)).undoSteps;
    await dragPixels(page, [[200, 200], [210, 205]]);
    expect((await state(page)).undoSteps).toBe(s0 + 1);
  });
});

describe('16: zoom, grid, pan and eyedropper in the browser', () => {
  /** Count of canvas pixels darker than the checkerboard on the canvas row at page y. Grid lines are the only dark things on a transparent area. */
  const darkOnRow = (page: AppPage, y: number) => page.evaluate((row) => {
    const c = document.getElementById('canvas') as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, Math.round(row - c.getBoundingClientRect().top), c.width, 1).data;
    let n = 0;
    for (let x = 0; x < c.width; x++) if (d[x * 4] < 200 && d[x * 4] > 100 && d[x * 4 + 3] === 255) n++;
    return n;
  }, y);

  it('draws the grid at 800 % and not at 400 %', async () => {
    const { page } = await openPart('nose');
    // Clear the whole part (select all, Delete) so the checkerboard shows. Then grid lines are the only dark pixels on a row.
    const [w, h] = (await state(page)).size!;
    await page.keyboard.press('r');
    await dragPixels(page, [[0, 0], [w - 1, h - 1]]);
    await page.keyboard.press('Delete');
    await page.keyboard.press('Escape');
    expect((await pixels(page)).every((v) => v === 0)).toBe(true);
    const dark = async () => darkOnRow(page, (await at(page, 0, Math.floor(h / 2))).y);
    for (const [zoom, grid] of [[400, false], [800, true], [400, false], [3200, true], [799, false]] as const) {
      await page.fill('[data-testid=opt-zoom]', String(zoom));
      await page.locator('[data-testid=opt-zoom]').dispatchEvent('change');
      const s = await state(page);
      expect(s.zoom).toBe(zoom);
      expect(s.grid, `zoom ${zoom}`).toBe(grid);
      const dk = await dark();
      expect(dk > 0, `grid pixels at ${zoom}`).toBe(grid);
    }
    await page.fill('[data-testid=opt-zoom]', '50');
    await page.locator('[data-testid=opt-zoom]').dispatchEvent('change');
    expect((await state(page)).zoom).toBe(100);
    await page.fill('[data-testid=opt-zoom]', '9000');
    await page.locator('[data-testid=opt-zoom]').dispatchEvent('change');
    expect((await state(page)).zoom).toBe(3200);
    await page.click('[data-testid=zoom-fit]');
    expect((await state(page)).zoom).toBeLessThan(800);
  });

  it('Space and drag pans and paints nothing', async () => {
    const { page } = await openPart('nose');
    await page.fill('[data-testid=opt-zoom]', '400');
    await page.locator('[data-testid=opt-zoom]').dispatchEvent('change');
    const s0 = await state(page);
    const before = await pixels(page);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.mouse.move(500, 400);
    await page.keyboard.down('Space');
    await page.mouse.down();
    await page.mouse.move(540, 430, { steps: 3 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    const s1 = await state(page);
    expect(Math.abs(s1.panX - s0.panX - 40)).toBeLessThan(1);
    expect(Math.abs(s1.panY - s0.panY - 30)).toBeLessThan(1);
    expect((await pixels(page)).equals(before)).toBe(true);
    expect(s1.undoSteps).toBe(0);
  });

  it('the eyedropper sets the paint colour to the RGBA under the cursor', async () => {
    const { page } = await openPart('face');
    const buf = await pixels(page);
    const [w] = (await state(page)).size!;
    let target = -1;
    for (let p = 0; p < buf.length / 4; p++) if (buf[p * 4 + 3] > 0 && buf[p * 4 + 3] < 255) { target = p; break; }
    expect(target, 'the face has a semi-transparent pixel').toBeGreaterThanOrEqual(0);
    await page.keyboard.press('i');
    const c = await at(page, target % w, Math.floor(target / w));
    await page.mouse.click(c.x, c.y);
    expect((await state(page)).colour).toEqual(Array.from(buf.subarray(target * 4, target * 4 + 4)));
    expect(await page.locator('[data-testid=colour-rgba]').innerText()).toBe(`rgba(${Array.from(buf.subarray(target * 4, target * 4 + 4)).join(', ')})`);
    expect((await state(page)).undoSteps).toBe(0);
  });
});

describe('15: mirror in the browser', () => {
  it('a stroke also changes the mirrored pixels', async () => {
    const { page } = await openPart('nose');
    const [w, h] = (await state(page)).size!;
    await page.keyboard.press('m');
    await setColour(page, '#00ff00');
    await page.keyboard.press('b');
    await dragPixels(page, [[10, 40], [10, 41]]);
    const px = await pixels(page);
    const at4 = (x: number, y: number) => Array.from(px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));
    expect(at4(10, 40)).toEqual([0, 255, 0, 255]);
    expect(at4(w - 1 - 10, 40)).toEqual([0, 255, 0, 255]);
    expect(h).toBeGreaterThan(41);
  });
});

describe('reference overlay', () => {
  it('shows the part as loaded under the edits, at 50 % by default, off by default', async () => {
    const { page } = await openPart('face');
    await page.keyboard.press('e');
    await dragPixels(page, [[190, 150], [190, 250]]);
    const probe = async () => {
      const p = await at(page, 190, 200);
      return page.evaluate(([x, y]) => { const c = document.getElementById('canvas') as HTMLCanvasElement; const r = c.getBoundingClientRect(); return Array.from(c.getContext('2d')!.getImageData(Math.round(x - r.left), Math.round(y - r.top), 1, 1).data); }, [p.x, p.y]);
    };
    const off = await probe();
    expect(off.slice(0, 3)).not.toEqual([0, 0, 0]);
    await page.click('[data-testid=toggle-ref]');
    expect((await state(page)).refOn).toBe(true);
    await page.waitForTimeout(200);
    const on = await probe();
    expect(on).not.toEqual(off);
    await page.fill('[data-testid=opt-ref-opacity]', '0');
    await page.locator('[data-testid=opt-ref-opacity]').dispatchEvent('change');
    expect(await probe()).toEqual(off);
  });
});

describe('17: save in the browser', () => {
  it('Save writes the PNG, keeps .orig.png and flips the badge', async () => {
    const dir = path.join(tmpDir(), 'parts');
    partsDetect(SHEET1, dir);
    const { page } = await openPart('body', dir);
    expect(await page.locator('[data-testid=part-row][data-id=body] [data-testid=badge]').innerText()).toBe('fail');
    const original = fs.readFileSync(path.join(dir, 'body.png'));
    expect(fs.existsSync(path.join(dir, 'checks.json'))).toBe(false); // parts detect writes none, the server checks in memory
    expect(fs.existsSync(path.join(dir, 'body.orig.png'))).toBe(false);
    expect(await page.locator('[data-testid=save]').isDisabled()).toBe(true);
    const edges = (await page.locator('[data-testid=overlay-edges]').innerText()).match(/edge: ([a-z, ]+) \(/)![1].split(', ');
    const [w, h] = (await state(page)).size!;
    await page.keyboard.press('e');
    await page.fill('[data-testid=opt-size]', '12');
    await page.locator('[data-testid=opt-size]').dispatchEvent('change');
    const line: Record<string, [number, number][]> = {
      top: [[0, 0], [w - 1, 0]], bottom: [[0, h - 1], [w - 1, h - 1]], left: [[0, 0], [0, h - 1]], right: [[w - 1, 0], [w - 1, h - 1]],
    };
    for (const e of edges) await dragPixels(page, line[e]);
    expect(await page.locator('[data-testid=unsaved]').count()).toBe(1);
    expect(await page.locator('[data-testid=edited]').count()).toBe(1);
    await page.click('[data-testid=save]');
    await page.waitForFunction(() => !(window as any).__fixui.state().dirty);
    await page.waitForSelector('[data-testid=no-failures]');
    expect(await page.locator('[data-testid=part-row][data-id=body] [data-testid=badge]').innerText()).toBe('pass');
    expect(await page.locator('[data-testid=unsaved]').count()).toBe(0);
    expect(fs.readFileSync(path.join(dir, 'body.orig.png')).equals(original)).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'body.png')).equals(original)).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8')).find((c: any) => c.id === 'body').passed).toBe(true);
    expect(page.errors).toEqual([]);
  });
});
