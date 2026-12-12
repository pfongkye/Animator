import { describe, expect, it } from 'vitest';
import { FLICK_REF_WIDTH, FLICK_W, trimFlicks, type Canvas } from '../src/mouth-fixes.js';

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
