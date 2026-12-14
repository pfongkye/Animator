import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, type AppOptions } from '../server/app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..', '..', '..');
export const FIXTURE = path.join(ROOT, 'lab/chars/fox-parts-v3/parts');
export const SHEET1 = path.join(ROOT, 'assets/image_2d6cf6ec.jpg');
export const SHEET2 = path.join(ROOT, 'assets/image_fa0f2925.jpg');
export const PARTS_BIN = path.join(ROOT, 'packages/parts/bin/parts.mjs');

export function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'fix-ui-'));
}

export function copyFixture(): string {
  const d = path.join(tmpDir(), 'parts');
  fs.cpSync(FIXTURE, d, { recursive: true });
  return d;
}

/** Copies the fox-parts-v3 character: parts/ and layout.json (which sits next to parts/). Returns the folder of the copy and its parts folder. */
export function copyCharacter(): { root: string; parts: string } {
  const root = tmpDir();
  fs.cpSync(FIXTURE, path.join(root, 'parts'), { recursive: true });
  fs.copyFileSync(path.join(FIXTURE, '..', 'layout.json'), path.join(root, 'layout.json'));
  return { root, parts: path.join(root, 'parts') };
}

/** Runs the real `parts detect` CLI. */
export function partsDetect(sheet: string, out: string, ...flags: string[]): void {
  execFileSync('node', [PARTS_BIN, 'detect', sheet, out, ...flags], { stdio: 'pipe' });
}

export interface Running {
  base: string;
  close(): Promise<void>;
  get(p: string): Promise<any>;
  post(p: string, body: unknown): Promise<{ status: number; json: any }>;
}

export async function start(options: AppOptions): Promise<Running> {
  const server: http.Server = createApp(options);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    base,
    close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }),
    get: async (p) => (await fetch(base + p)).json(),
    post: async (p, body) => {
      const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      return { status: res.status, json: await res.json() };
    },
  };
}

export const sheetBody = (file: string, flags: Record<string, boolean> = {}) => ({ data: fs.readFileSync(file).toString('base64'), flags });

/** Every file in a folder as name -> bytes. */
export function readAll(dir: string): Map<string, Buffer> {
  return new Map(fs.readdirSync(dir).sort().map((f) => [f, fs.readFileSync(path.join(dir, f))]));
}
