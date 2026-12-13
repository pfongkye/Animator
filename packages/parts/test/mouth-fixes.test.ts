import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { loadPng } from '../src/check-dir.js';
import { FLICK_REF_WIDTH, FLICK_W, TEETH_MAX_HEIGHT, limitTeeth, trimFlicks, type Canvas } from '../src/mouth-fixes.js';

const V3 = path.resolve(import.meta.dirname, '../../../lab/chars/fox-parts-v3');

/** A solid bar 40 rows tall and `width` px wide on a transparent canvas, top row at y 10. */
function bar(width: number): Canvas {
  const w = width + 20, h = 140, rgba = new Uint8Array(w * h * 4);
  for (let y = 10; y < 50; y++) for (let x = 10; x < 10 + width; x++) rgba.set([30, 15, 10, 255], (y * w + x) * 4);
  return { rgba, w, h, x0: 0, y0: 0 };
}
const alpha = (p: Canvas, x: number, y: number) => p.rgba[(y * p.w + x) * 4 + 3];
/** Width of the cleared strip at the left end of row y, in px. */
const cleared = (p: Canvas, y: number) => { let x = 10; while (alpha(p, x, y) === 0) x++; return x - 10; };

describe('trimFlicks scaling with the mouth width', () => {
  it('clears FLICK_W px at the reference width and a sheet scale of 1', () => {
    const p = bar(FLICK_REF_WIDTH);
    trimFlicks(p, 1);
    expect(cleared(p, 40)).toBe(FLICK_W);
  });

  it('doubles the strip on a mouth twice the reference width', () => {
    const p = bar(2 * FLICK_REF_WIDTH);
    trimFlicks(p, 1);
    expect(cleared(p, 40)).toBe(2 * FLICK_W);
  });

  it('uses the full opaque width, so a 597 px outline scales by 597 / 275 = 2.17', () => {
    const p = bar(597);
    trimFlicks(p, 1);
    expect(cleared(p, 40)).toBe(Math.round(FLICK_W * (597 / FLICK_REF_WIDTH)));
  });

  it('never goes under the sheet scale: a narrow mouth at scale 2 clears 2 x FLICK_W', () => {
    const p = bar(100);
    trimFlicks(p, 2);
    expect(cleared(p, 40)).toBe(2 * FLICK_W);
  });
});

describe('limitTeeth', () => {
  const WHITE = [255, 255, 255, 255], DARK = [125, 45, 44, 255];
  /** 100 wide, 60 tall: white band rows 2 to 31 (30 rows), a pale row 32, dark from row 33. */
  const interior = (): Canvas => {
    const p: Canvas = { rgba: new Uint8Array(100 * 60 * 4), w: 100, h: 60, x0: 0, y0: 0 };
    for (let y = 0; y < 60; y++) for (let x = 0; x < 100; x++) p.rgba.set(y >= 2 && y <= 31 ? WHITE : y === 32 ? [187, 139, 137, 255] : DARK, (y * 100 + x) * 4);
    return p;
  };
  const px = (p: Canvas, x: number, y: number) => [...p.rgba.slice((y * p.w + x) * 4, (y * p.w + x) * 4 + 4)];

  it('cuts the band to TEETH_MAX_HEIGHT of the width and paints the rest dark', () => {
    const p = interior();
    const n = limitTeeth(p);
    const limit = Math.round(100 * TEETH_MAX_HEIGHT);
    expect(limit).toBe(7);
    expect(n).toBe((32 + 1 - (2 + limit)) * 100);
    expect(px(p, 50, 2 + limit - 1)).toEqual(WHITE);
    expect(px(p, 50, 2 + limit)).toEqual(DARK);
    expect(px(p, 50, 32)).toEqual(DARK);
  });

  it('changes nothing on a band at or under the limit, so a second run is a no-op', () => {
    const p = interior();
    limitTeeth(p);
    const before = p.rgba.slice();
    expect(limitTeeth(p)).toBe(0);
    expect(p.rgba).toEqual(before);
  });

  it('the committed fox-parts-v3 mouth_interior has a band at or under the limit', async () => {
    const img = await loadPng(path.join(V3, 'parts/mouth_interior.png'));
    const copy = { rgba: img.rgba.slice(), w: img.width, h: img.height, x0: 0, y0: 0 };
    expect(limitTeeth(copy)).toBe(0);
    const light = (y: number) => {
      let n = 0;
      for (let x = 0; x < img.width; x++) { const i = (y * img.width + x) * 4; if (img.rgba[i] >= 200 && img.rgba[i + 1] >= 200 && img.rgba[i + 2] >= 200) n++; }
      return n >= img.width * 0.4;
    };
    let y = 0, rows = 0;
    while (y < img.height && !light(y)) y++;
    while (y < img.height && light(y)) { rows++; y++; }
    expect(rows).toBeLessThanOrEqual(Math.round(img.width * TEETH_MAX_HEIGHT));
  });
});
