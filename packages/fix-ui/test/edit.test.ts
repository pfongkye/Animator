// Unit tests of the edit core (criteria 11 to 16). No DOM, no server.
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BRUSH, LIMITS, colourDistance, makeImg, pixelAt, type Brush, type Colour, type Img } from '../src/edit/pixels.js';
import { History, HISTORY_DEPTH } from '../src/edit/history.js';
import { encodePng } from '../src/edit/png.js';
import { EditSession } from '../src/edit/session.js';
import { maskCount } from '../src/edit/selection.js';
import { extractClip } from '../src/edit/transform.js';
import { GRID_FROM, ZOOM, clampZoom, showGrid } from '../src/edit/view.js';

const RED: Colour = [200, 30, 30, 255], BLUE: Colour = [20, 40, 220, 255], GREEN: Colour = [30, 180, 60, 255], PAINT: Colour = [250, 250, 0, 255];

function set(img: Img, x: number, y: number, c: Colour): void { img.data.set(c, (y * img.width + x) * 4); }
function rect(img: Img, x0: number, y0: number, w: number, h: number, c: Colour): void {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(img, x, y, c);
}

/** 100 x 60 test part: a red block, a blue block, a green block, one semi-transparent pixel, rest transparent. */
function testImg(): Img {
  const img = makeImg(100, 60);
  rect(img, 10, 10, 30, 30, RED);
  rect(img, 50, 12, 20, 25, BLUE);
  rect(img, 15, 45, 40, 10, GREEN);
  set(img, 80, 30, [90, 100, 110, 77]);
  return img;
}
const bytes = (img: Img) => Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
const same = (a: Img, b: Img) => bytes(a).equals(bytes(b));
const copyOf = (img: Img) => makeImg(img.width, img.height, new Uint8ClampedArray(img.data));
const colours = (img: Img, mask?: Uint8Array) => {
  const s = new Set<string>();
  for (let p = 0; p < img.width * img.height; p++) if (!mask || mask[p]) s.add(Array.from(img.data.subarray(p * 4, p * 4 + 4)).join(','));
  return s;
};
const strokeAcross: [number, number][] = [[0, 20], [99, 20]];

describe('constants from the spec table', () => {
  it('has the ranges and defaults of the Edit tools table', () => {
    expect(LIMITS.size).toEqual({ min: 1, max: 64, def: 8 });
    expect(LIMITS.hardness).toEqual({ min: 0, max: 100, def: 100 });
    expect(LIMITS.opacity).toEqual({ min: 1, max: 100, def: 100 });
    expect(LIMITS.tolerance).toEqual({ min: 0, max: 255, def: 32 });
    expect(DEFAULT_BRUSH).toEqual({ size: 8, hardness: 100, opacity: 100 });
    expect(HISTORY_DEPTH).toBe(50);
    expect([ZOOM.min, ZOOM.max, GRID_FROM]).toEqual([100, 3200, 800]);
  });
});

describe('11: erase, paint, move and scale change the pixels, undo restores them exactly, redo reapplies', () => {
  const cases: [string, (s: EditSession) => void][] = [
    ['erase', (s) => s.stroke([[20, 20], [30, 25]], 'erase', DEFAULT_BRUSH, PAINT)],
    ['paint', (s) => s.stroke([[45, 5], [60, 5]], 'paint', DEFAULT_BRUSH, PAINT)],
    ['move', (s) => { s.selectRect(10, 10, 39, 39); s.moveBy(7, 4); }],
    ['scale', (s) => { s.selectRect(10, 10, 39, 39); s.scale(150); }],
    ['scale of the whole part', (s) => s.scale(50)],
  ];
  for (const [name, op] of cases) {
    it(name, () => {
      const s = new EditSession(testImg());
      const before = copyOf(s.img);
      op(s);
      expect(same(s.img, before), `${name} must change pixels`).toBe(false);
      const after = copyOf(s.img);
      expect(s.undoSteps).toBe(1);
      expect(s.undo()).toBe(true);
      expect(same(s.img, before)).toBe(true);
      expect(s.redo()).toBe(true);
      expect(same(s.img, after)).toBe(true);
    });
  }

  it('holds 50 steps. The 51st step drops the oldest', () => {
    const s = new EditSession(testImg());
    const original = copyOf(s.img);
    const afterFirst: Img[] = [];
    for (let i = 0; i < 51; i++) {
      expect(s.stroke([[i, 58]], 'paint', { size: 1, hardness: 100, opacity: 100 }, PAINT)).toBe(true);
      if (i === 0) afterFirst.push(copyOf(s.img));
    }
    expect(s.undoSteps).toBe(50);
    let undone = 0;
    while (s.undo()) undone++;
    expect(undone).toBe(50);
    expect(same(s.img, afterFirst[0]), 'oldest step is gone: undo stops at the state after step 1').toBe(true);
    expect(same(s.img, original)).toBe(false);
  });

  it('History: a new step clears redo, and a selection change is not a step', () => {
    const h = new History(0, 3);
    h.push(1); h.push(2);
    h.undo();
    h.push(9);
    expect(h.redoSteps).toBe(0);
    expect(h.current).toBe(9);
    const s = new EditSession(testImg());
    s.selectRect(0, 0, 10, 10);
    s.selectWand(20, 20, 0);
    s.clearSelection();
    expect(s.undoSteps).toBe(0);
  });

  it('a stroke that changes nothing is not a step', () => {
    const s = new EditSession(testImg());
    s.selectRect(0, 0, 5, 5);
    expect(s.stroke([[50, 50]], 'paint', DEFAULT_BRUSH, PAINT)).toBe(false);
    expect(s.undoSteps).toBe(0);
  });

  it('dirty follows undo and save', () => {
    const s = new EditSession(testImg());
    expect(s.dirty).toBe(false);
    s.stroke([[45, 5]], 'paint', DEFAULT_BRUSH, PAINT);
    expect(s.dirty).toBe(true);
    s.markSaved();
    expect(s.dirty).toBe(false);
    s.undo();
    expect(s.dirty).toBe(true);
  });
});

describe('brush', () => {
  it('opacity blends, hardness softens the edge, erase lowers alpha', () => {
    const img = makeImg(30, 30);
    const s = new EditSession(img);
    const half: Brush = { size: 9, hardness: 100, opacity: 50 };
    s.stroke([[15, 15]], 'paint', half, [255, 0, 0, 255]);
    expect(pixelAt(img, 15, 15)).toEqual([255, 0, 0, 128]);
    const soft = makeImg(30, 30);
    new EditSession(soft).stroke([[15, 15]], 'paint', { size: 20, hardness: 0, opacity: 100 }, PAINT);
    expect(pixelAt(soft, 15, 15)[3]).toBe(255);
    const edge = pixelAt(soft, 15 + 7, 15)[3];
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(255);
    const e = new EditSession(img);
    e.stroke([[15, 15]], 'erase', { size: 9, hardness: 100, opacity: 50 }, PAINT);
    expect(pixelAt(img, 15, 15)[3]).toBe(64);
  });

  it('size 1 changes one pixel, size 8 a disc', () => {
    const img = makeImg(30, 30);
    new EditSession(img).stroke([[10, 10]], 'paint', { size: 1, hardness: 100, opacity: 100 }, PAINT);
    let n = 0;
    for (let i = 3; i < img.data.length; i += 4) if (img.data[i]) n++;
    expect(n).toBe(1);
    const big = makeImg(30, 30);
    new EditSession(big).stroke([[15, 15]], 'paint', DEFAULT_BRUSH, PAINT);
    n = 0;
    for (let i = 3; i < big.data.length; i += 4) if (big.data[i]) n++;
    expect(n).toBeGreaterThan(40);
    expect(n).toBeLessThan(64);
  });
});

describe('12: a selection limits paint and erase', () => {
  const makers: [string, (s: EditSession) => void][] = [
    ['rectangle', (s) => s.selectRect(20, 5, 70, 40)],
    ['lasso', (s) => s.selectLasso([[20, 5], [75, 12], [60, 45], [25, 38]])],
    ['wand', (s) => s.selectWand(12, 12, 0)],
  ];
  for (const [name, select] of makers) {
    for (const mode of ['paint', 'erase'] as const) {
      it(`${name} selection, ${mode} stroke across its edge`, () => {
        const s = new EditSession(testImg());
        const before = copyOf(s.img);
        select(s);
        const mask = new Uint8Array(s.mask!);
        expect(maskCount(mask)).toBeGreaterThan(100);
        expect(s.stroke(strokeAcross, mode, { size: 30, hardness: 100, opacity: 100 }, PAINT)).toBe(true);
        let inside = 0;
        for (let p = 0; p < mask.length; p++) {
          const a = before.data.subarray(p * 4, p * 4 + 4), b = s.img.data.subarray(p * 4, p * 4 + 4);
          if (!mask[p]) expect(Array.from(b), `pixel ${p} outside the selection`).toEqual(Array.from(a));
          else if (Buffer.compare(Buffer.from(a), Buffer.from(b)) !== 0) inside++;
        }
        expect(inside).toBeGreaterThan(0);
      });
    }
  }

  it('bucket fill stays inside the selection', () => {
    const s = new EditSession(testImg());
    const before = copyOf(s.img);
    s.selectRect(0, 0, 24, 59);
    s.bucket(20, 20, 0, PAINT);
    for (let y = 0; y < 60; y++) for (let x = 25; x < 100; x++) expect(pixelAt(s.img, x, y)).toEqual(pixelAt(before, x, y));
    expect(pixelAt(s.img, 20, 20)).toEqual(PAINT);
  });

  it('Shift adds and Alt subtracts', () => {
    const s = new EditSession(testImg());
    s.selectRect(0, 0, 9, 9);
    s.selectRect(20, 20, 29, 29, 'add');
    expect(maskCount(s.mask!)).toBe(200);
    s.selectRect(0, 0, 4, 9, 'subtract');
    expect(maskCount(s.mask!)).toBe(150);
  });
});

describe('13: selection transforms keep pixels exact', () => {
  it('move by whole px keeps the pixels identical at the new place', () => {
    const s = new EditSession(testImg());
    s.selectRect(10, 10, 39, 39);
    const before = extractClip(s.img, s.mask!)!;
    s.moveBy(25, 12);
    const after = extractClip(s.img, s.mask!)!;
    expect([after.x, after.y]).toEqual([before.x + 25, before.y + 12]);
    expect(Buffer.from(after.rgba).equals(Buffer.from(before.rgba))).toBe(true);
    expect(pixelAt(s.img, 10, 10)).toEqual([0, 0, 0, 0]);
  });

  it('flipping twice returns the original pixels', () => {
    for (const axis of ['h', 'v'] as const) {
      const s = new EditSession(testImg());
      const before = copyOf(s.img);
      s.selectRect(8, 8, 52, 40);
      s.flip(axis);
      expect(same(s.img, before)).toBe(false);
      s.flip(axis);
      expect(same(s.img, before)).toBe(true);
    }
  });

  it('four 90 degree rotations return the original pixels, on a box with odd and even sides', () => {
    const s = new EditSession(testImg());
    const before = copyOf(s.img);
    s.selectRect(10, 10, 30, 34); // 21 x 25
    for (let i = 0; i < 4; i++) {
      s.rotate(90);
      if (i === 0) expect(same(s.img, before)).toBe(false);
    }
    expect(same(s.img, before)).toBe(true);
    const t = new EditSession(testImg());
    t.selectRect(10, 10, 41, 36); // 32 x 27
    t.rotate(180); t.rotate(180);
    expect(same(t.img, before)).toBe(true);
    t.rotate(-90); t.rotate(90);
    expect(same(t.img, before)).toBe(true);
  });

  it('scale 200 % then 50 % adds no colour that was not in the selection', () => {
    const s = new EditSession(testImg());
    s.selectRect(12, 12, 38, 38);
    const known = colours(s.img, s.mask);
    known.add('0,0,0,0');
    s.scale(200);
    for (const c of colours(s.img, s.mask)) expect(known.has(c), c).toBe(true);
    s.scale(50);
    for (const c of colours(s.img, s.mask)) expect(known.has(c), c).toBe(true);
  });

  it('rotate by 37 degrees adds no colour either', () => {
    const s = new EditSession(testImg());
    s.selectRect(10, 10, 39, 39);
    const known = colours(s.img, s.mask);
    s.rotate(37);
    for (const c of colours(s.img, s.mask)) expect(known.has(c), c).toBe(true);
  });

  it('copy then paste gives a pixel-identical copy (pasted 55 px to the right)', () => {
    const s = new EditSession(testImg());
    s.selectRect(10, 10, 39, 39);
    const clip = extractClip(s.img, s.mask!)!;
    s.copy();
    s.clearSelection();
    expect(s.paste(55, 0)).toBe(true);
    const pasted = extractClip(s.img, s.mask!)!;
    expect([pasted.x, pasted.y]).toEqual([clip.x + 55, clip.y]);
    expect(Buffer.from(pasted.rgba).equals(Buffer.from(clip.rgba))).toBe(true);
    expect(pixelAt(s.img, 10, 10)).toEqual(RED); // the original stays
  });

  it('delete and fill act on the selection only', () => {
    const s = new EditSession(testImg());
    expect(s.delete()).toBe(false);
    s.selectRect(10, 10, 19, 19);
    expect(s.fill(PAINT)).toBe(true);
    expect(pixelAt(s.img, 15, 15)).toEqual(PAINT);
    expect(pixelAt(s.img, 25, 25)).toEqual(RED);
    expect(s.delete()).toBe(true);
    expect(pixelAt(s.img, 15, 15)).toEqual([0, 0, 0, 0]);
  });

  it('moves the whole part when nothing is selected', () => {
    const s = new EditSession(testImg());
    expect(s.moveBy(3, 2)).toBe(true);
    expect(pixelAt(s.img, 13, 12)).toEqual(RED);
    expect(pixelAt(s.img, 10, 10)).toEqual([0, 0, 0, 0]);
    expect(s.mask).toBeUndefined();
  });

  it('arrow-key moves merge into one step when asked to', () => {
    const s = new EditSession(testImg());
    s.selectRect(10, 10, 39, 39);
    s.moveBy(1, 0); s.moveBy(1, 0, true); s.moveBy(1, 0, true);
    expect(s.undoSteps).toBe(1);
    s.undo();
    expect(pixelAt(s.img, 10, 10)).toEqual(RED);
  });
});

describe('14: wand and bucket use the same colour distance and the same sets', () => {
  /** Two separate red blocks and a blue block between them, on transparent. */
  function two(): Img {
    const img = makeImg(40, 20);
    rect(img, 2, 2, 8, 8, RED);
    rect(img, 12, 2, 8, 8, BLUE);
    rect(img, 22, 2, 8, 8, RED);
    return img;
  }
  const changed = (a: Img, b: Img) => { const m = new Uint8Array(a.width * a.height); for (let p = 0; p < m.length; p++) if (!Buffer.from(a.data.subarray(p * 4, p * 4 + 4)).equals(Buffer.from(b.data.subarray(p * 4, p * 4 + 4)))) m[p] = 255; return m; };

  it('distance is the largest channel difference', () => {
    expect(colourDistance([10, 20, 30, 255], 0, [12, 15, 30, 250], 0)).toBe(5);
    expect(colourDistance([0, 0, 0, 0], 0, [255, 255, 255, 255], 0)).toBe(255);
  });

  it('tolerance 0 selects exactly the connected pixels of one colour', () => {
    const s = new EditSession(two());
    s.selectWand(5, 5, 0);
    expect(maskCount(s.mask!)).toBe(64);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 40; x++) expect(!!s.mask![y * 40 + x]).toBe(x >= 2 && x < 10 && y >= 2 && y < 10);
  });

  it('tolerance 255 selects every connected pixel', () => {
    const s = new EditSession(two());
    s.selectWand(5, 5, 255);
    expect(maskCount(s.mask!)).toBe(40 * 20);
  });

  it('bucket changes the same pixels as the wand selects, at tolerance 0, 32 and 255', () => {
    const fill: Colour = [1, 2, 3, 4];
    for (const tol of [0, 32, 255]) {
      const img = two();
      const wand = new EditSession(copyOf(img));
      wand.selectWand(25, 5, tol);
      const filled = copyOf(img);
      new EditSession(filled).bucket(25, 5, tol, fill);
      expect(Array.from(changed(img, filled)), `tolerance ${tol}`).toEqual(Array.from(wand.mask!));
    }
  });

  it('tolerance 32 joins near colours and keeps far ones out', () => {
    const img = makeImg(10, 1);
    for (let x = 0; x < 10; x++) set(img, x, 0, [100 + x * 10, 0, 0, 255]);
    const s = new EditSession(img);
    s.selectWand(0, 0, 32);
    expect(maskCount(s.mask!)).toBe(4); // 100, 110, 120, 130
  });

  it('connectivity is 4: a diagonal neighbour is not joined', () => {
    const img = makeImg(3, 3);
    set(img, 0, 0, RED); set(img, 1, 1, RED);
    const s = new EditSession(img);
    s.selectWand(0, 0, 0);
    expect(maskCount(s.mask!)).toBe(1);
  });
});

describe('15: mirror', () => {
  it('a stroke at x = 10 on a part 100 px wide also changes x = 89, and the result is symmetric', () => {
    const img = makeImg(100, 40);
    const s = new EditSession(img);
    s.stroke([[10, 20]], 'paint', DEFAULT_BRUSH, PAINT, true);
    expect(pixelAt(img, 10, 20)).toEqual(PAINT);
    expect(pixelAt(img, 89, 20)).toEqual(PAINT);
    for (let y = 0; y < 40; y++) for (let x = 0; x < 100; x++) expect(pixelAt(img, x, y)).toEqual(pixelAt(img, 99 - x, y));
  });

  it('without mirror x = 89 stays empty', () => {
    const img = makeImg(100, 40);
    new EditSession(img).stroke([[10, 20]], 'paint', DEFAULT_BRUSH, PAINT, false);
    expect(pixelAt(img, 89, 20)).toEqual([0, 0, 0, 0]);
  });

  it('a mirrored bucket fill fills both sides', () => {
    const img = makeImg(100, 40);
    rect(img, 5, 5, 10, 10, RED);
    rect(img, 85, 5, 10, 10, RED);
    new EditSession(img).bucket(8, 8, 0, PAINT, true);
    expect(pixelAt(img, 8, 8)).toEqual(PAINT);
    expect(pixelAt(img, 91, 8)).toEqual(PAINT);
  });
});

describe('16: grid and eyedropper', () => {
  it('the grid shows at 800 % and above, not at 400 %', () => {
    expect(showGrid(800)).toBe(true);
    expect(showGrid(3200)).toBe(true);
    expect(showGrid(400)).toBe(false);
    expect(showGrid(799)).toBe(false);
  });
  it('zoom is limited to 100 to 3200 %', () => {
    expect(clampZoom(50)).toBe(100);
    expect(clampZoom(9000)).toBe(3200);
    expect(clampZoom(412.4)).toBe(412);
  });
  it('the eyedropper reads the full RGBA of a pixel', () => {
    expect(pixelAt(testImg(), 80, 30)).toEqual([90, 100, 110, 77]);
  });
});

describe('PNG encoding for save', () => {
  it('writes straight RGBA that pngjs reads back byte for byte, including transparent and semi-transparent pixels', async () => {
    const img = testImg();
    set(img, 0, 0, [9, 8, 7, 0]); // alpha 0 keeps its RGB
    const png = PNG.sync.read(Buffer.from(await encodePng(img)));
    expect([png.width, png.height]).toEqual([100, 60]);
    expect(Buffer.from(png.data).equals(bytes(img))).toBe(true);
  });
});
