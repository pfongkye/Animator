import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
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

/** Runs `parts check`, which writes checks.json. It exits 1 when a part fails, and that is expected here. */
export const PARTS_CHECK = (dir: string): void => { try { execFileSync('node', [PARTS_BIN, 'check', dir], { stdio: 'pipe' }); } catch (e) { if ((e as { status?: number }).status !== 1) throw e; } };

/**
 * A parts folder with 0, 1, 2 or 3 failures, built from sheet 1 (`parts detect`), which has three:
 * mouth_keyed mouth-corners, body edge-touch and mouth_interior interior-no-outline.
 * Chosen: the passing PNGs of lab/chars/fox-parts-v3/parts replace the parts that must not fail (0 failures: the body is the fixture body with its outer pixel ring cleared, 1 failure: body only,
 * 2 failures: body and mouth_keyed). `parts check` then writes checks.json. With `withLayout` the folder sits in a
 * character folder next to a copy of layout.json, so approved.json has a layout hash.
 */
export function failingParts(failures: 0 | 1 | 2 | 3, withLayout = false): string {
  const root = tmpDir();
  const dir = path.join(root, 'parts');
  partsDetect(SHEET1, dir);
  const fixed = failures === 0 ? ['mouth_keyed', 'mouth_interior'] : failures === 1 ? ['mouth_keyed', 'mouth_interior'] : failures === 2 ? ['mouth_interior'] : [];
  for (const id of fixed) fs.copyFileSync(path.join(FIXTURE, `${id}.png`), path.join(dir, `${id}.png`));
  if (failures === 0) {
    // The fixture body touches the image edge (606 px). Clearing the outer ring of pixels makes it pass.
    const body = PNG.sync.read(fs.readFileSync(path.join(FIXTURE, 'body.png')));
    for (let y = 0; y < body.height; y++) for (let x = 0; x < body.width; x++) {
      if (x === 0 || y === 0 || x === body.width - 1 || y === body.height - 1) body.data[(y * body.width + x) * 4 + 3] = 0;
    }
    fs.writeFileSync(path.join(dir, 'body.png'), PNG.sync.write(body));
  }
  if (withLayout) fs.copyFileSync(path.join(FIXTURE, '..', 'layout.json'), path.join(root, 'layout.json'));
  PARTS_CHECK(dir);
  return dir;
}
