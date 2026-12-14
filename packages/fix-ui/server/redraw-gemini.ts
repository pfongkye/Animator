// Redraw through the Gemini API (docs/decisions.md). UNTESTED AGAINST THE REAL SERVICE: the sandbox blocks the API,
// so the request and response shapes follow the public REST documentation and no test calls it.
// The key comes from GEMINI_API_KEY at call time. It is sent in the x-goog-api-key header only: never in the URL,
// never logged, never stored on the object, never in an error text.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { Redraw } from './redraw.js';

/** Image model. Chosen: gemini-2.5-flash-image. Not checked against the live API. */
export const GEMINI_MODEL = 'gemini-2.5-flash-image';
export const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
/** Most seconds one request may take. Chosen: 120. */
export const GEMINI_TIMEOUT_S = 120;

type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

const MIME: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

export class GeminiRedraw implements Redraw {
  /** `fetchFn` is the HTTP call. Tests pass a mock. */
  constructor(private readonly fetchFn: FetchFn = globalThis.fetch as unknown as FetchFn) {}

  async redraw(partId: string, prompt: string, referencePath: string): Promise<Buffer> {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is not set. Set it, or start fix-ui with --offline.');
    const clean = (s: string): string => s.split(key).join('[key]');
    const mimeType = MIME[path.extname(referencePath).toLowerCase()] ?? 'image/png';
    const body = {
      contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType, data: fs.readFileSync(referencePath).toString('base64') } }] }],
      generationConfig: { responseModalities: ['IMAGE'] },
    };
    let res;
    try {
      res = await this.fetchFn(GEMINI_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_S * 1000),
      });
    } catch (e) {
      throw new Error(clean(`Gemini request for ${partId} failed: ${(e as Error).message}`));
    }
    let json: any;
    try { json = await res.json(); } catch { json = undefined; }
    if (!res.ok) throw new Error(clean(`Gemini request for ${partId} failed: HTTP ${res.status}${json?.error?.message ? `, ${String(json.error.message)}` : ''}`));
    const parts: any[] = json?.candidates?.[0]?.content?.parts ?? [];
    const image = parts.find((p) => p?.inlineData?.data || p?.inline_data?.data);
    const data: string | undefined = image?.inlineData?.data ?? image?.inline_data?.data;
    if (!data) throw new Error(`Gemini returned no image for ${partId}`);
    try { return await sharp(Buffer.from(data, 'base64')).png().toBuffer(); } catch { throw new Error(`Gemini returned data that is not an image for ${partId}`); }
  }
}
