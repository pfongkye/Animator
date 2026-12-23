// specs/M1-redraw.md criteria 2 to 8, offline: every Redraw here is a stub that returns a real picture.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../src/cli.js';
import { detectPartsWithCrops } from '../src/detect.js';
import { writeResult } from '../src/crops.js';
import { fixDir } from '../src/fix.js';
import { redrawDir } from '../src/redraw/dir.js';
import { RECORDED_DIR, StubRedraw, type Redraw } from '../src/redraw/redraw.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SHEET1 = path.join(ROOT, 'assets/image_2d6cf6ec.jpg');
const RECORDED_BODY = fs.readFileSync(path.join(RECORDED_DIR, 'body.png'));

let dir: string;
let tmp: string;

/** Sheet 1 cut and fixed: only body is left with needsRegeneration (edge-touch 285 px). */
async function sheet1Folder(): Promise<string> {
  const d = path.join(tmp, 'parts');
  await writeResult(d, await detectPartsWithCrops(SHEET1, { trimMouthFlicks: true, cleanMouthInterior: true }));
  await fixDir(d);
  return d;
}

const hashes = (d: string) => Object.fromEntries(fs.readdirSync(d).sort().map((f) => [f, fs.readFileSync(path.join(d, f)).toString('base64')]));
const checks = (d: string) => JSON.parse(fs.readFileSync(path.join(d, 'checks.json'), 'utf8')) as { id: string; passed: boolean; needsRegeneration?: boolean }[];

/** A Redraw that returns the next picture of `pictures` on each call and records the prompts. */
function sequence(pictures: (Buffer | string)[]): Redraw & { prompts: string[] } {
  const prompts: string[] = [];
  let i = 0;
  return {
    prompts,
    async redraw(_id, prompt) {
      prompts.push(prompt);
      const p = pictures[Math.min(i++, pictures.length - 1)];
      return typeof p === 'string' ? fs.readFileSync(p) : p;
    },
  };
}
const blank = () => sharp({ create: { width: 256, height: 256, channels: 3, background: '#ff00ff' } }).png().toBuffer();

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'redraw-'));
  dir = await sheet1Folder();
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('redrawDir', () => {
  it('criterion 2: sheet 1 offline redraws only body, in 1 call, and the new body passes', async () => {
    expect(checks(dir).filter((c) => c.needsRegeneration).map((c) => c.id)).toEqual(['body']);
    const oldBody = fs.readFileSync(path.join(dir, 'body.png'));
    const stub = new StubRedraw();
    const r = await redrawDir(dir, { redraw: stub, reference: SHEET1 });
    expect(r.calls).toBe(1);
    expect(stub.calls.map((c) => c.partId)).toEqual(['body']);
    expect(stub.calls[0].referencePath).toBe(SHEET1);
    expect(fs.readFileSync(path.join(dir, 'body.orig.png')).equals(oldBody)).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'body.png')).equals(oldBody)).toBe(false);
    const after = checks(dir);
    expect(after.find((c) => c.id === 'body')!.passed).toBe(true);
    expect(after.some((c) => c.needsRegeneration)).toBe(false);
    const log = JSON.parse(fs.readFileSync(path.join(dir, 'redraws.json'), 'utf8'));
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ id: 'body', attempt: 1, rules: ['edge-touch'], result: 'kept', after: [] });
  });

  it('criterion 3: a failing drawing then a passing one makes 2 calls, the second prompt names the failure', async () => {
    const stub = sequence([SHEET1, RECORDED_BODY]);
    const r = await redrawDir(dir, { redraw: stub, reference: SHEET1 });
    expect(r.calls).toBe(2);
    expect(stub.prompts[0]).not.toContain('The last drawing failed');
    expect(stub.prompts[1]).toContain('The last drawing failed: This part runs off the edge of the picture, so some of it is missing.');
    const log = JSON.parse(fs.readFileSync(path.join(dir, 'redraws.json'), 'utf8'));
    expect(log.map((e: { result: string }) => e.result)).toEqual(['failed', 'kept']);
    expect(log[0].after.map((f: { rule: string }) => f.rule)).toContain('edge-touch');
  });

  it('criterion 4: a drawing that always fails leaves the PNG byte-identical after 2 attempts', async () => {
    const before = fs.readFileSync(path.join(dir, 'body.png'));
    const r = await redrawDir(dir, { redraw: sequence([SHEET1]), reference: SHEET1, attempts: 2 });
    expect(r.calls).toBe(2);
    expect(r.stillFailing).toEqual(['body']);
    expect(fs.readFileSync(path.join(dir, 'body.png')).equals(before)).toBe(true);
    expect(fs.existsSync(path.join(dir, 'body.orig.png'))).toBe(false);
    expect(checks(dir).find((c) => c.id === 'body')!.needsRegeneration).toBe(true);
  });

  it('criterion 5: a drawing with no crop of the label is no-crop and counts as an attempt', async () => {
    const r = await redrawDir(dir, { redraw: sequence([await blank(), RECORDED_BODY]), reference: SHEET1 });
    expect(r.calls).toBe(2);
    const log = JSON.parse(fs.readFileSync(path.join(dir, 'redraws.json'), 'utf8'));
    expect(log.map((e: { result: string }) => e.result)).toEqual(['no-crop', 'kept']);
  });

  it('criterion 6: --max-calls 1 with two parts to redraw makes 1 call and lists the other as not tried', async () => {
    const c = checks(dir).map((x) => (x.id === 'nose' ? { ...x, passed: false, needsRegeneration: true, failures: [{ rule: 'edge-touch', message: 'nose: edge-touch', measured: 3, limit: 0 }] } : x));
    fs.writeFileSync(path.join(dir, 'checks.json'), JSON.stringify(c));
    const r = await redrawDir(dir, { redraw: sequence([RECORDED_BODY]), reference: SHEET1, maxCalls: 1 });
    expect(r.calls).toBe(1);
    expect(r.notTried).toEqual(['body']);
  });

  it('criterion 8: a folder with no needsRegeneration makes 0 calls and changes no file', async () => {
    await redrawDir(dir, { redraw: new StubRedraw(), reference: SHEET1 });
    const before = hashes(dir);
    const stub = new StubRedraw();
    const r = await redrawDir(dir, { redraw: stub, reference: SHEET1 });
    expect(r.calls).toBe(0);
    expect(stub.calls).toHaveLength(0);
    expect(hashes(dir)).toEqual(before);
  });
});

describe('parts redraw CLI', () => {
  let saved: string | undefined;
  let savedFetch: typeof globalThis.fetch;
  let out: string[];
  let restore: (() => void)[];
  beforeEach(() => {
    saved = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    savedFetch = globalThis.fetch;
    out = [];
    restore = (['log', 'error'] as const).map((k) => {
      const orig = console[k];
      console[k] = (...a: unknown[]) => { out.push(a.join(' ')); };
      return () => { console[k] = orig; };
    });
  });
  afterEach(() => {
    for (const r of restore) r();
    globalThis.fetch = savedFetch;
    if (saved === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = saved;
  });

  it('--offline redraws and prints the number of calls; exit 0 when nothing is left', async () => {
    expect(await main(['redraw', dir, '--reference', SHEET1, '--offline'])).toBe(0);
    expect(out.join('\n')).toMatch(/1 call/);
  });

  it('criterion 6 via the CLI: --max-calls 1 with two parts exits 1', async () => {
    const c = checks(dir).map((x) => (x.id === 'nose' ? { ...x, passed: false, needsRegeneration: true, failures: [{ rule: 'edge-touch', message: 'nose: edge-touch', measured: 3, limit: 0 }] } : x));
    fs.writeFileSync(path.join(dir, 'checks.json'), JSON.stringify(c));
    expect(await main(['redraw', dir, '--reference', SHEET1, '--offline', '--max-calls', '1'])).toBe(1);
    expect(out.join('\n')).toMatch(/not tried: body/);
  });

  it('criterion 7: no --offline and no key exits 2 and writes no file', async () => {
    const before = hashes(dir);
    expect(await main(['redraw', dir, '--reference', SHEET1])).toBe(2);
    expect(out.join('\n')).toMatch(/GEMINI_API_KEY/);
    expect(hashes(dir)).toEqual(before);
  });

  it('criterion 7: a fetch error that carries the key leaves the key out of every output and file', async () => {
    const KEY = 'test-key-AIza-0123456789';
    process.env.GEMINI_API_KEY = KEY;
    globalThis.fetch = (async () => { throw new Error(`connect failed for key ${KEY}`); }) as unknown as typeof fetch;
    expect(await main(['redraw', dir, '--reference', SHEET1, '--attempts', '1'])).toBe(1);
    expect(out.join('\n')).not.toContain(KEY);
    for (const f of fs.readdirSync(dir)) expect(fs.readFileSync(path.join(dir, f)).includes(KEY), f).toBe(false);
    const log = JSON.parse(fs.readFileSync(path.join(dir, 'redraws.json'), 'utf8'));
    expect(log[0].result).toBe('error');
  });

  it('rejects a missing --reference and bad numbers', async () => {
    expect(await main(['redraw', dir, '--offline'])).toBe(2);
    expect(await main(['redraw', dir, '--reference', SHEET1, '--offline', '--max-calls', '0'])).toBe(2);
    expect(await main(['redraw', dir, '--reference', SHEET1, '--offline', '--attempts', 'x'])).toBe(2);
  });
});
