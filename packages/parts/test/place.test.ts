import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { computeLayout, HEAD_TO_BODY_RATIO, readPartSizes, type Landmarks, type PartSizes } from '../src/place.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const FOX = path.join(ROOT, 'lab/chars');
const LANDMARKS_FILE = path.join(FOX, 'fox/landmarks.json');
const BIN = path.resolve(import.meta.dirname, '../bin/parts.mjs');
const raw = JSON.parse(fs.readFileSync(LANDMARKS_FILE, 'utf8'));
const landmarks: Landmarks = raw;
const lm: any = raw;
const CANVAS = { width: 1100, height: 1100 };
const ROLES = ['face', 'eye_L', 'eye_R', 'lash_L', 'lash_R', 'iris_L', 'iris_R', 'brow_L', 'brow_R', 'nose', 'mouth_inner', 'hair_front', 'body'];

let sizes: PartSizes;
beforeAll(async () => {
  sizes = await readPartSizes(path.join(FOX, 'fox-parts-v2/parts'));
});

const centre = (b: number[]): [number, number] => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const xs = (pts: number[][]) => pts.map((p) => p[0]);
const ys = (pts: number[][]) => pts.map((p) => p[1]);
const range = (v: number[]) => [Math.min(...v), Math.max(...v)];

/** Landmark box (x0, y0, x1, y1) per layout role. */
function landmarkBoxes(): Record<string, number[]> {
  const brow = (s: 'L' | 'R') => {
    const l = lm.brows[s].line;
    return [range(xs(l))[0], range(ys(l))[0], range(xs(l))[1], range(ys(l))[1]];
  };
  const iris = (s: 'L' | 'R') => {
    const i = lm.eyes[s].iris;
    return [i.cx - i.rx, i.cy - i.ry, i.cx + i.rx, i.cy + i.ry];
  };
  const sk = lm.skull;
  return {
    face: [range(xs(sk))[0], range(ys(sk))[0], range(xs(sk))[1], range(ys(sk))[1]],
    eye_L: lm.eyes.L.box,
    eye_R: lm.eyes.R.box,
    iris_L: iris('L'),
    iris_R: iris('R'),
    brow_L: brow('L'),
    brow_R: brow('R'),
    nose: lm.nose.box,
    mouth_inner: lm.mouth.box,
  };
}

describe('computeLayout on the fox', () => {
  it('criterion 1: has an entry for every role and no warning', () => {
    const { layout, warnings } = computeLayout(sizes, landmarks);
    expect(Object.keys(layout).sort()).toEqual([...ROLES].sort());
    expect(warnings).toEqual([]);
  });

  it('criterion 2: cx, cy within 5 px and w within 5 % of the landmark box', () => {
    const { layout } = computeLayout(sizes, landmarks);
    for (const [role, box] of Object.entries(landmarkBoxes())) {
      const [cx, cy] = centre(box);
      if (role.startsWith('iris_')) {
        expect(Math.abs(layout[role].w - (box[2] - box[0])) / (box[2] - box[0]), `${role} w`).toBeLessThanOrEqual(0.05);
        continue;
      }
      expect(Math.abs(layout[role].cx - cx), `${role} cx`).toBeLessThanOrEqual(5);
      expect(Math.abs(layout[role].cy - cy), `${role} cy`).toBeLessThanOrEqual(5);
      expect(Math.abs(layout[role].w - (box[2] - box[0])) / (box[2] - box[0]), `${role} w`).toBeLessThanOrEqual(0.05);
    }
  });

  it('criterion 2: each iris is at the centre of mass of its eye white', () => {
    const { layout: l } = computeLayout(sizes, landmarks);
    // Values measured by Iki's measure_layers on the composed fox-parts-v2 layers: eye mass centre (662, 529) and (438, 526), canvas px.
    expect(Math.abs(l.iris_L.cx - 662)).toBeLessThanOrEqual(1);
    expect(Math.abs(l.iris_L.cy - 529)).toBeLessThanOrEqual(1);
    expect(Math.abs(l.iris_R.cx - 438)).toBeLessThanOrEqual(1);
    expect(Math.abs(l.iris_R.cy - 526)).toBeLessThanOrEqual(1);
    expect([l.iris_L.cx, l.iris_L.cy, l.iris_R.cx, l.iris_R.cy]).toEqual([662, 530, 438, 527]);
  });

  it('criterion 3: head 636 px, eye spacing 34.4 %, nose 15.1 %, mouth 40.3 % of head width', () => {
    const { layout: l } = computeLayout(sizes, landmarks);
    expect(Math.abs(l.face.w - 636) / 636).toBeLessThanOrEqual(0.05);
    const pct = (v: number) => (100 * v) / l.face.w;
    expect(Math.abs(pct(l.iris_L.cx - l.iris_R.cx) - 34.4)).toBeLessThanOrEqual(2);
    expect(Math.abs(pct(l.nose.w) - 15.1)).toBeLessThanOrEqual(2);
    expect(Math.abs(pct(l.mouth_inner.w) - 40.3)).toBeLessThanOrEqual(2);
  });

  it('criterion 4 and 4a: body top at or above neckTopY, bottom at the canvas bottom, w = head / 0.7', () => {
    const { layout: l } = computeLayout(sizes, landmarks);
    const body = sizes.body!;
    const h = Math.round((l.body.w * body.height) / body.width);
    expect(l.body.cy - h / 2).toBeLessThanOrEqual(755);
    expect(l.body.cy + h / 2).toBeGreaterThanOrEqual(CANVAS.height);
    expect(l.body.cy + h / 2).toBeLessThanOrEqual(CANVAS.height + 1);
    expect(l.body.w).toBe(909);
    expect(l.body.w).toBe(Math.round(636 / HEAD_TO_BODY_RATIO));
    expect(Math.abs(l.face.w / l.body.w - 0.7)).toBeLessThanOrEqual(0.01);
  });

  it('criterion 4: a full body keeps its height and starts at neckTopY', () => {
    const tall = { ...sizes, body: { width: 600, height: 1200 } };
    const { layout: l, warnings } = computeLayout(tall, landmarks, { fullBody: true });
    const h = Math.round((l.body.w * 1200) / 600);
    expect(Math.round(l.body.cy - h / 2)).toBe(755);
    expect(warnings).toEqual([]);
  });

  it('criterion 5: hair_front top is at or below the skull top', () => {
    const { layout: l } = computeLayout(sizes, landmarks);
    const hair = sizes.hair_front!;
    const h = (l.hair_front.w * hair.height) / hair.width;
    expect(l.hair_front.cy - h / 2).toBeGreaterThanOrEqual(Math.min(...ys(lm.skull)) - 0.5);
  });

  it('criterion 6: compose-args.json layouts equal layout.json', () => {
    for (const dir of ['fox-parts-v2', 'fox-parts']) {
      const args = JSON.parse(fs.readFileSync(path.join(FOX, dir, 'compose-args.json'), 'utf8'));
      const generated = JSON.parse(fs.readFileSync(path.join(FOX, dir, 'layout.json'), 'utf8'));
      expect(args.layout, dir).toEqual(generated.layout);
    }
  });

  it('criterion 6: layout.json equals what computeLayout returns for the parts', async () => {
    for (const dir of ['fox-parts-v2', 'fox-parts']) {
      const generated = JSON.parse(fs.readFileSync(path.join(FOX, dir, 'layout.json'), 'utf8'));
      const fresh = computeLayout(await readPartSizes(path.join(FOX, dir, 'parts')), landmarks);
      expect(generated, dir).toEqual(JSON.parse(JSON.stringify(fresh)));
    }
  });
});

describe('warnings and exit codes (criterion 8)', () => {
  it('names each role that has no landmark', () => {
    const cut: Landmarks = { ...landmarks, nose: undefined, mouth: undefined };
    const { layout, warnings } = computeLayout(sizes, cut);
    expect(warnings.map((w) => w.role).sort()).toEqual(['mouth_inner', 'nose']);
    expect(layout.nose).toBeUndefined();
    expect(layout.face).toBeDefined();
  });

  const run = (...args: string[]) => spawnSync('node', [BIN, 'place', ...args], { encoding: 'utf8' });
  const partsDir = path.join(FOX, 'fox-parts-v2/parts');

  it('exits 0 without warnings and writes layout.json', () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'place-')), 'layout.json');
    expect(run(partsDir, LANDMARKS_FILE, out).status).toBe(0);
    const written = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(written.warnings).toEqual([]);
    expect(Object.keys(written.layout)).toHaveLength(ROLES.length);
  });

  it('exits 1 with a warning and still writes layout.json', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'place-'));
    const { nose: _nose, ...rest } = lm;
    const lmFile = path.join(dir, 'landmarks.json');
    fs.writeFileSync(lmFile, JSON.stringify(rest));
    const out = path.join(dir, 'layout.json');
    const r = run(partsDir, lmFile, out);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('nose');
    expect(JSON.parse(fs.readFileSync(out, 'utf8')).warnings[0].role).toBe('nose');
  });

  it('exits 2 on bad usage', () => {
    expect(run(partsDir).status).toBe(2);
    expect(run(partsDir, LANDMARKS_FILE).status).toBe(2);
    expect(run(partsDir, LANDMARKS_FILE, '/tmp/x.json', '--bogus').status).toBe(2);
  });
});
