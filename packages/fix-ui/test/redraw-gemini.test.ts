// GeminiRedraw with fetch mocked. No test calls the real service.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { GEMINI_MODEL, GEMINI_URL, GeminiRedraw } from '../../parts/src/redraw/gemini.js';
import { RECORDED_DIR, StubRedraw } from '../../parts/src/redraw/redraw.js';

const KEY = 'test-key-AIza-0123456789';
const REF = path.join(RECORDED_DIR, 'body.png');
let saved: string | undefined;
beforeEach(() => { saved = process.env.GEMINI_API_KEY; delete process.env.GEMINI_API_KEY; });
afterEach(() => { if (saved === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = saved; });

const png = () => sharp({ create: { width: 4, height: 4, channels: 3, background: '#ff00ff' } }).png().toBuffer();
const ok = (data: string) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'here' }, { inlineData: { mimeType: 'image/png', data } }] } }] }) });

describe('GeminiRedraw (offline, fetch mocked)', () => {
  it('without GEMINI_API_KEY throws a clear error and makes no request', async () => {
    let calls = 0;
    const g = new GeminiRedraw(async () => { calls++; return ok(''); });
    await expect(g.redraw('body', 'p', REF)).rejects.toThrow(/GEMINI_API_KEY is not set/);
    expect(calls).toBe(0);
  });

  it('reads the key at call time and sends it in the header only, with the prompt and the reference image', async () => {
    const g = new GeminiRedraw(async (url, init) => {
      expect(url).toBe(GEMINI_URL);
      expect(url).toContain(GEMINI_MODEL);
      expect(url).not.toContain(KEY);
      expect(init.headers['x-goog-api-key']).toBe(KEY);
      const body = JSON.parse(init.body);
      expect(init.body).not.toContain(KEY);
      expect(body.contents[0].parts[0].text).toBe('draw a body');
      expect(body.contents[0].parts[1].inlineData.mimeType).toBe('image/png');
      expect(body.contents[0].parts[1].inlineData.data).toBe(fs.readFileSync(REF).toString('base64'));
      return ok((await png()).toString('base64'));
    });
    process.env.GEMINI_API_KEY = KEY; // set after construction: the key is read at call time
    const out = await g.redraw('body', 'draw a body', REF);
    expect((await sharp(out).metadata()).format).toBe('png');
  });

  it('never puts the key in an error text', async () => {
    process.env.GEMINI_API_KEY = KEY;
    const cases: [string, ConstructorParameters<typeof GeminiRedraw>[0]][] = [
      ['http error that echoes the key', async () => ({ ok: false, status: 403, json: async () => ({ error: { message: `bad key ${KEY}` } }) })],
      ['network error that echoes the key', async () => { throw new Error(`connect failed for ${KEY}`); }],
      ['no image in the answer', async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: `no ${KEY}` }] } }] }) })],
      ['data that is not an image', async () => ok(Buffer.from('not an image').toString('base64'))],
    ];
    for (const [name, f] of cases) {
      const err = await new GeminiRedraw(f).redraw('body', 'p', REF).then(() => undefined, (e: Error) => e);
      expect(err, name).toBeInstanceOf(Error);
      expect(err!.message, name).not.toContain(KEY);
      expect(String(err!.stack), name).not.toContain(KEY);
    }
  });
});

describe('StubRedraw', () => {
  it('returns the recorded PNG, records the call and refuses a part with no recording', async () => {
    const s = new StubRedraw();
    expect((await s.redraw('body', 'p1', REF)).equals(fs.readFileSync(path.join(RECORDED_DIR, 'body.png')))).toBe(true);
    expect(s.calls).toEqual([{ partId: 'body', prompt: 'p1', referencePath: REF }]);
    await expect(s.redraw('nose', 'p', REF)).rejects.toThrow(/no recorded drawing for nose/);
    await expect(s.redraw('../body', 'p', REF)).rejects.toThrow(/no recorded drawing/);
  });
});
