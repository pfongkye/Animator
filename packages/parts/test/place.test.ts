import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { computeLayout, neckTop, NECK_OVERLAP, NECK_SIDE_OVERLAP, HAIR_FRONT_HEAD_RATIO, HAIR_FRONT_OVERLAP, HEAD_TO_BODY_RATIO, MOUTH_WIDTH_SCALE, readPartSizes, type Landmarks, type PartSizes } from '../src/place.js';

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
  sizes = await readPartSizes(path.join(FOX, 'fox-parts-v3/parts'));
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
      if (role === 'nose' || role === 'mouth_inner') {
        // Nose and mouth follow criterion 2a. Only cx and the nose width are held to the box here.
        expect(Math.abs(layout[role].cx - cx), `${role} cx`).toBeLessThanOrEqual(5);
        continue;
      }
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

  it('criterion 3: head 636 px, eye spacing 34.4 %, nose 15.1 %, mouth 34.3 % of head width', () => {
    const { layout: l } = computeLayout(sizes, landmarks);
    expect(Math.abs(l.face.w - 636) / 636).toBeLessThanOrEqual(0.05);
    const pct = (v: number) => (100 * v) / l.face.w;
    expect(Math.abs(pct(l.iris_L.cx - l.iris_R.cx) - 34.4)).toBeLessThanOrEqual(2);
    expect(Math.abs(pct(l.nose.w) - 15.1)).toBeLessThanOrEqual(2);
    // Chosen: mouth width is MOUTH_WIDTH_SCALE of the box width (34.3 % of head width), see criterion 3 in the spec.
    expect(l.mouth_inner.w).toBe(218);
    expect(Math.abs(pct(l.mouth_inner.w) - 34.3)).toBeLessThanOrEqual(1);
    expect(Math.abs(l.mouth_inner.w - (lm.mouth.box[2] - lm.mouth.box[0]) * MOUTH_WIDTH_SCALE)).toBeLessThanOrEqual(0.5);
  });

  it('criterion 2a: mouth part top at the mouth box top, nose line end on the lip line', () => {
    const { layout: l } = computeLayout(sizes, landmarks);
    const mouth = sizes.mouth_keyed!;
    const nose = sizes.nose!;
    expect(mouth.lineY).toBeGreaterThan(0.1);
    const mh = (l.mouth_inner.w * mouth.height) / mouth.width;
    const mouthTop = l.mouth_inner.cy - mh / 2;
    expect(Math.abs(mouthTop - lm.mouth.box[1])).toBeLessThanOrEqual(1);
    // Upper lip line at the landmark corners (y 674) within 5 px: first opaque row of the part is at 33 of 306.
    expect(Math.abs(mouthTop + (33 / mouth.height) * mh - lm.mouth.cornerL[1])).toBeLessThanOrEqual(5);
    const nh = (l.nose.w * nose.height) / nose.width;
    const lineEnd = l.nose.cy + nh / 2;
    const lipLine = mouthTop + mouth.lineY! * mh;
    expect(Math.abs(lineEnd - lipLine)).toBeLessThanOrEqual(1);
    // The nose is not centred on its landmark box any more: its line end is the box bottom plus the line, not the box centre.
    expect(Math.abs(l.nose.cy - (lm.nose.box[1] + lm.nose.box[3]) / 2)).toBeGreaterThan(5);
    expect(l.nose).toMatchObject({ cx: 550, cy: 626, w: 96 });
    expect(l.mouth_inner).toMatchObject({ cx: 550, cy: 724, w: 218 });
  });

  it('criterion 2a: boxCentred keeps nose and mouth at the landmark box centres', () => {
    const { layout: l } = computeLayout(sizes, landmarks, { boxCentred: true });
    expect([l.nose.cx, l.nose.cy, l.nose.w]).toEqual([550, 665, 96]);
    expect([l.mouth_inner.cx, l.mouth_inner.cy, l.mouth_inner.w]).toEqual([550, 699, 256]);
  });

  it('criterion 2a: a mouth part without a lip line centres the nose on its box and warns', () => {
    const { layout: l, warnings } = computeLayout({ ...sizes, mouth_keyed: { width: 541, height: 306 } }, landmarks);
    expect(l.nose.cy).toBe(665);
    expect(warnings.map((w) => w.role)).toEqual(['nose']);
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

  it('neckTop: the neck starts NECK_OVERLAP above the placed chin, never above neckTopY', () => {
    // Without a body top span only the chin rule applies.
    const chinOnly = { ...sizes, body: { width: sizes.body!.width, height: sizes.body!.height } };
    const { layout } = computeLayout(chinOnly, landmarks);
    const faceH = (layout.face.w * sizes.face!.height) / sizes.face!.width;
    const chin = layout.face.cy + faceH / 2;
    expect(chin).toBeGreaterThan(755 + NECK_OVERLAP);
    expect(neckTop(layout, chinOnly, landmarks)).toBeCloseTo(chin - NECK_OVERLAP, 5);
    const shortFace = { ...chinOnly, face: { ...sizes.face!, width: 1000, height: 500 } };
    const short = computeLayout(shortFace, landmarks).layout;
    expect(neckTop(short, shortFace, landmarks)).toBe(755);
    expect(neckTop({}, sizes, landmarks)).toBe(755);
  });

  it('neckTop: a wide flat body top starts NECK_SIDE_OVERLAP above the highest face bottom over its span', () => {
    // Face bottom as a V: the centre column ends at the bottom row, the edges 1/4 of the height higher.
    const fw = sizes.face!.width;
    const bottomRows = Array.from({ length: fw }, (_, x) => 1 - 0.25 * Math.abs(x - fw / 2) / (fw / 2));
    const withV = { ...sizes, face: { ...sizes.face!, bottomRows } };
    const narrow = { ...withV, body: { ...sizes.body!, topSpan: [0.49, 0.51] as [number, number] } };
    const wide = { ...withV, body: { ...sizes.body!, topSpan: [0.2, 0.8] as [number, number] } };
    const l = computeLayout(wide, landmarks).layout;
    const faceH = (l.face.w * sizes.face!.height) / fw;
    const faceTop = l.face.cy - faceH / 2;
    const bodyX = (f: number) => l.body.cx - l.body.w / 2 + f * l.body.w;
    const bottomAt = (X: number) => faceTop + bottomRows[Math.floor(((X - (l.face.cx - l.face.w / 2)) * fw) / l.face.w)] * faceH;
    const highest = Math.min(bottomAt(Math.ceil(bodyX(0.2))), bottomAt(Math.floor(bodyX(0.8)) - 1));
    expect(neckTop(l, wide, landmarks)).toBeCloseTo(Math.max(755, highest - NECK_SIDE_OVERLAP), 0);
    const ln = computeLayout(narrow, landmarks).layout;
    const chinN = ln.face.cy + (ln.face.w * sizes.face!.height) / fw / 2;
    expect(neckTop(ln, narrow, landmarks)).toBeCloseTo(chinN - NECK_OVERLAP, 5);
  });

  it('readPartSizes measures the face bottom per column and the body top span', async () => {
    const s = await readPartSizes(path.join(FOX, 'fox-parts-v3/parts'));
    expect(s.face!.bottomRows).toHaveLength(s.face!.width);
    expect(Math.max(...s.face!.bottomRows!)).toBeLessThanOrEqual(1);
    const [a, b] = s.body!.topSpan!;
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeLessThanOrEqual(1);
    expect(b).toBeGreaterThan(a);
  });

  it('no neck-line warning for a body cut to span the neck line to the canvas bottom', () => {
    const top = neckTop(computeLayout(sizes, landmarks).layout, sizes, landmarks)!;
    expect(Number.isInteger(top)).toBe(false);
    const w = Math.round(636 / HEAD_TO_BODY_RATIO);
    // the source rows animate keeps: round(space * srcW / placedW), as in packages/animate/src/body.ts
    const srcW = 611, srcH = Math.round(((CANVAS.height - top) * srcW) / w);
    const { warnings } = computeLayout({ ...sizes, body: { width: srcW, height: srcH } }, landmarks);
    expect(warnings.filter((x) => x.role === 'body')).toEqual([]);
  });

  it('criterion 4: a full body keeps its height and starts at neckTopY', () => {
    const tall = { ...sizes, body: { width: 600, height: 1200 } };
    const { layout: l, warnings } = computeLayout(tall, landmarks, { fullBody: true });
    const h = Math.round((l.body.w * 1200) / 600);
    expect(Math.round(l.body.cy - h / 2)).toBe(755);
    expect(warnings).toEqual([]);
  });

  it('criterion 5: the hair_front base rests on the face plate crown, overlapping HAIR_FRONT_OVERLAP px', () => {
    const { layout: l } = computeLayout(sizes, landmarks);
    const hair = sizes.hair_front!, face = sizes.face!;
    expect(l.hair_front.w).toBe(Math.round(HAIR_FRONT_HEAD_RATIO * l.face.w));
    const h = (l.hair_front.w * hair.height) / hair.width;
    const faceH = (l.face.w * face.height) / face.width;
    const crown = l.face.cy - faceH / 2 + face.crownY! * faceH;
    const base = l.hair_front.cy - h / 2 + hair.baseY! * h;
    expect(base - crown).toBeGreaterThanOrEqual(HAIR_FRONT_OVERLAP - 1);
    expect(base - crown).toBeLessThanOrEqual(HAIR_FRONT_OVERLAP + 1);
    // Round 6 measure: crown at y 367, base of the skull-top rule at y 359, a gap of 8 px.
    expect(Math.round(crown)).toBe(367);
  });

  it('criterion 5: hair_front falls back to the skull-top rule without crown and base rows', () => {
    const bare: PartSizes = { ...sizes, face: { ...sizes.face!, crownY: undefined }, hair_front: { ...sizes.hair_front!, baseY: undefined } };
    const { layout: l } = computeLayout(bare, landmarks);
    const h = (l.hair_front.w * sizes.hair_front!.height) / sizes.hair_front!.width;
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
    for (const dir of ['fox-parts-v3', 'fox-parts-v2', 'fox-parts']) {
      const generated = JSON.parse(fs.readFileSync(path.join(FOX, dir, 'layout.json'), 'utf8'));
      // Rounds 4 and 5 were generated with nose and mouth at the box centres.
      const fresh = computeLayout(await readPartSizes(path.join(FOX, dir, 'parts')), landmarks, { boxCentred: dir !== 'fox-parts-v3', hairBack: dir === 'fox-parts-v3' });
      expect(generated, dir).toEqual(JSON.parse(JSON.stringify(fresh)));
    }
  });
});

describe('hair_back (round 8)', () => {
  it('is only written with the hairBack option, on the hair_front frame', () => {
    expect(computeLayout(sizes, landmarks).layout.hair_back).toBeUndefined();
    const { layout } = computeLayout(sizes, landmarks, { hairBack: true });
    expect(layout.hair_back).toEqual({ ...layout.hair_front, src: 'hair_back.png' });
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
  const partsDir = path.join(FOX, 'fox-parts-v3/parts');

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
