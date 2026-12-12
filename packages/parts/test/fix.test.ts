import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkPart, edgeBandMask, measureRule, type CheckablePart, type PartCheck } from '../src/checks.js';
import { checkDir, loadDir } from '../src/check-dir.js';
import { writeResult } from '../src/crops.js';
import { detectPartsWithCrops } from '../src/detect.js';
import { despill, fixDir, fixPart, type FixDirResult } from '../src/fix.js';
import { CROP_PAD, EDGE_BAND, FLICK_W } from '../src/mouth-fixes.js';
import { INTERIOR_OUTLINE_MAX, RULE_CODES } from '../src/rules.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SHEET1 = path.join(ROOT, 'assets/image_2d6cf6ec.jpg');
const SHEET2 = path.join(ROOT, 'assets/image_fa0f2925.jpg');
const WIDE_MOUTH = path.join(ROOT, 'assets/image_44c08d26.png');
const BIN = path.resolve(import.meta.dirname, '../bin/parts.mjs');

interface Run { dir: string; orig: string; before: PartCheck[]; result: FixDirResult }
let s1: Run, s2: Run, wide: Run;

/** Detects a sheet without fix flags, keeps a copy of the crops, then runs fixDir. */
async function detectAndFix(sheet: string): Promise<Run> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-'));
  await writeResult(dir, await detectPartsWithCrops(sheet));
  const orig = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-orig-'));
  fs.cpSync(dir, orig, { recursive: true });
  const before = await checkDir(orig);
  return { dir, orig, before, result: await fixDir(dir) };
}

beforeAll(async () => {
  [s1, s2, wide] = await Promise.all([detectAndFix(SHEET1), detectAndFix(SHEET2), detectAndFix(WIDE_MOUTH)]);
});

const byId = (checks: PartCheck[], id: string) => checks.find((c) => c.id === id)!;
const png = (dir: string, id: string) => fs.readFileSync(path.join(dir, `${id}.png`));

describe('criterion 1: sheet 1 mouth-corners', () => {
  it('fails at 11.1 % before, passes after, one trim-mouth-flicks entry for mouth_keyed', () => {
    expect(byId(s1.before, 'mouth_keyed').failures).toMatchObject([{ rule: 'mouth-corners', measured: 11.1 }]);
    expect(byId(s1.result.checks, 'mouth_keyed').passed).toBe(true);
    const trims = s1.result.fixes.filter((f) => f.fix === 'trim-mouth-flicks');
    expect(trims).toEqual([{ id: 'mouth_keyed', fix: 'trim-mouth-flicks', rule: 'mouth-corners', before: 11.1, after: 4.9 }]);
    const json = JSON.parse(fs.readFileSync(path.join(s1.dir, 'fixes.json'), 'utf8'));
    expect(json).toEqual(s1.result.fixes);
  });
});

describe('wide mouth (assets/image_44c08d26.png, 603 px mouth_keyed crop)', () => {
  it('fails mouth-corners at 9.6 % before, passes after with the other mouth rules green', async () => {
    expect(byId(wide.before, 'mouth_keyed').failures).toMatchObject([{ rule: 'mouth-corners', measured: 9.6 }]);
    const after = byId(wide.result.checks, 'mouth_keyed');
    expect(after.passed).toBe(true);
    expect(after.needsRegeneration).toBeFalsy();
    const fix = wide.result.fixes.find((f) => f.id === 'mouth_keyed')!;
    expect(fix).toMatchObject({ fix: 'trim-mouth-flicks', rule: 'mouth-corners', before: 9.6 });
    expect(fix.after).toBeLessThanOrEqual(5);
    const { images } = await loadDir(wide.dir);
    const img = { id: 'mouth_keyed', label: 'mouth_keyed' as const, ...images.get('mouth_keyed')! };
    for (const rule of ['outline-closed', 'mouth-green-flat', 'edge-touch'] as const) {
      expect(checkPart(img).failures.map((f) => f.rule), rule).not.toContain(rule);
    }
    expect(measureRule(img, 'outline-closed')).toBe(0);
    expect(measureRule(img, 'edge-touch')).toBe(0);
  });
});

describe('criterion 2: sheet 1 mouth_interior', () => {
  it('fails interior-no-outline before, passes it and edge-touch (0 px) after', async () => {
    expect(byId(s1.before, 'mouth_interior').failures).toMatchObject([{ rule: 'interior-no-outline', measured: 73.1 }]);
    const after = byId(s1.result.checks, 'mouth_interior');
    expect(after.passed).toBe(true);
    expect(s1.result.fixes.filter((f) => f.id === 'mouth_interior')).toEqual([
      { id: 'mouth_interior', fix: 'clean-mouth-interior', rule: 'interior-no-outline', before: 73.1, after: 22.3 },
    ]);
    const { images } = await loadDir(s1.dir);
    const img = { id: 'mouth_interior', label: 'mouth_interior' as const, ...images.get('mouth_interior')! };
    expect(measureRule(img, 'edge-touch')).toBe(0);
  });

  it('detect --clean-mouth-interior no longer reaches the crop edge (the 201 px defect)', async () => {
    const r = await detectPartsWithCrops(SHEET1, { cleanMouthInterior: true });
    const i = r.parts.findIndex((p) => p.label === 'mouth_interior');
    expect(checkPart({ ...r.crops[i], label: 'mouth_interior' }).passed).toBe(true);
  });
});

describe('criterion 3: sheet 2', () => {
  it('no table fix runs and no pixel changes except despill', () => {
    expect(s2.result.fixes).toEqual([]);
    const parts = JSON.parse(fs.readFileSync(path.join(s2.orig, 'parts.json'), 'utf8')) as { id: string }[];
    for (const p of parts) {
      if (s2.result.despilled[p.id]) continue;
      expect(png(s2.dir, p.id).equals(png(s2.orig, p.id)), p.id).toBe(true);
    }
  });

  it(`mouth_interior passes interior-no-outline without a fix, measured 0.1 % (limit ${INTERIOR_OUTLINE_MAX} %)`, () => {
    expect(byId(s2.before, 'mouth_interior').passed).toBe(true);
    expect(byId(s2.result.checks, 'mouth_interior').passed).toBe(true);
  });
});

describe('criterion 4: despill', () => {
  // 40x40 opaque square, every pixel magenta-tinted.
  const square = (label: CheckablePart['label']): CheckablePart => {
    const w = 40, rgba = new Uint8Array(w * w * 4);
    for (let i = 0; i < w * w; i++) rgba.set([200, 60, 190, 255], i * 4);
    return { id: label, label, rgba, width: w, height: w };
  };

  it('changes only pixels within 3 px of the part edge', () => {
    const part = square('face');
    const before = new Uint8Array(part.rgba);
    const band = edgeBandMask(part, EDGE_BAND);
    expect(despill(part)).toBeGreaterThan(0);
    let inner = 0, changedInBand = 0;
    for (let i = 0; i < part.width * part.height; i++) {
      const same = [0, 1, 2, 3].every((k) => part.rgba[i * 4 + k] === before[i * 4 + k]);
      const x = i % part.width, y = (i / part.width) | 0;
      const depth = Math.min(x, y, part.width - 1 - x, part.height - 1 - y);
      if (depth >= EDGE_BAND) { inner++; expect(same).toBe(true); }
      else if (!same) changedInBand++;
      if (!same) expect(band[i]).toBe(1);
    }
    expect(inner).toBe((40 - 2 * EDGE_BAND) ** 2);
    expect(changedInBand).toBe(40 * 40 - inner);
  });

  it('leaves mouth_interior byte-identical, tongue pixels included', async () => {
    const { images } = await loadDir(s2.orig);
    const img = images.get('mouth_interior')!;
    const part: CheckablePart = { id: 'mouth_interior', label: 'mouth_interior', ...img, rgba: new Uint8Array(img.rgba) };
    // Magenta in the edge band, so despill would act on any other label.
    const band = edgeBandMask(part, EDGE_BAND);
    for (let i = 0; i < part.width * part.height; i++) if (band[i]) part.rgba.set([220, 40, 200], i * 4);
    const before = Buffer.from(part.rgba);
    expect(despill(part)).toBe(0);
    expect(Buffer.from(part.rgba).equals(before)).toBe(true);
    expect(despill({ ...part, label: 'face', rgba: new Uint8Array(part.rgba) })).toBeGreaterThan(0);
  });
});

describe('criterion 5: fox body', () => {
  it('needsRegeneration with edge-touch still listed (285 px sheet 1, 606 px sheet 2)', () => {
    for (const [run, px] of [[s1, 285], [s2, 606]] as const) {
      const body = byId(run.result.checks, 'body');
      expect(body.needsRegeneration).toBe(true);
      expect(body.failures).toMatchObject([{ rule: 'edge-touch', measured: px, limit: 0 }]);
      const json = JSON.parse(fs.readFileSync(path.join(run.dir, 'checks.json'), 'utf8'));
      expect(json.filter((c: PartCheck) => c.needsRegeneration).map((c: PartCheck) => c.id)).toEqual(['body']);
    }
  });

  it('a failure with no fix in the table changes no pixel', async () => {
    const { images } = await loadDir(s2.orig);
    const body = { id: 'body', label: 'body' as const, ...images.get('body')! };
    const fixed = fixPart(body, byId(s2.before, 'body').failures);
    expect(fixed.fixes).toEqual([]);
    expect(fixed.image.rgba).toBe(body.rgba);
  });
});

describe('criterion 6: passing parts', () => {
  it('sheet 1 parts that pass are byte-identical after parts fix, apart from despill', () => {
    for (const c of s1.before) {
      if (!c.passed || s1.result.despilled[c.id]) continue;
      expect(png(s1.dir, c.id).equals(png(s1.orig, c.id)), c.id).toBe(true);
    }
  });

  it('fixPart without failures returns the part unchanged', async () => {
    const { images } = await loadDir(s1.orig);
    const mouth = { id: 'mouth_keyed', label: 'mouth_keyed' as const, ...images.get('mouth_keyed')! };
    const fixed = fixPart(mouth, []);
    expect(fixed).toMatchObject({ dx: 0, dy: 0, fixes: [] });
    expect(fixed.image.rgba).toBe(mouth.rgba);
  });
});

describe('criterion 7: CLI', () => {
  const run = (...args: string[]) => spawnSync('node', [BIN, ...args], { encoding: 'utf8' });
  const written = (dir: string) => ['checks.json', 'fixes.json'].every((f) => fs.existsSync(path.join(dir, f)));

  it('exits 1 when a part needs regeneration, 0 when none does, and writes both files', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-cli-'));
    fs.cpSync(s1.orig, dir, { recursive: true });
    fs.rmSync(path.join(dir, 'checks.json'));
    const r1 = run('fix', dir);
    expect(r1.status).toBe(1);
    expect(r1.stdout).toContain('mouth_keyed trim-mouth-flicks: mouth-corners 11.1 -> 4.9');
    expect(r1.stdout).toContain('body needsRegeneration');
    expect(written(dir)).toBe(true);

    const result = await detectPartsWithCrops(SHEET2);
    const keep = (id: string) => id !== 'body';
    const dir0 = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-cli-'));
    await writeResult(dir0, { parts: result.parts.filter((p) => keep(p.id)), crops: result.crops.filter((c) => keep(c.id)) });
    expect(run('fix', dir0).status).toBe(0);
    expect(written(dir0)).toBe(true);
    const checks = JSON.parse(fs.readFileSync(path.join(dir0, 'checks.json'), 'utf8'));
    expect(checks.every((c: PartCheck) => c.needsRegeneration === false)).toBe(true);
  });

  it('exits 2 on bad usage', () => {
    expect(run('fix').status).toBe(2);
    expect(run('fix', s2.dir, 'extra').status).toBe(2);
    expect(run('fix', s2.dir, '--bogus').status).toBe(2);
  });
});

describe('criterion 8: named constants', () => {
  it('FLICK_W, the despill band and the crop pad are exported constants', () => {
    expect(FLICK_W).toBe(14);
    expect(EDGE_BAND).toBe(3);
    expect(CROP_PAD).toBe(2);
    expect(RULE_CODES).toContain('interior-no-outline');
  });
});
