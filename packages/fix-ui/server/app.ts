import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { isPartId, listPartIds, readFolder } from './folder.js';
import { boxesOf, continueSheet, EditError, openSheet, type Edit, type Flags, type SheetSession } from './sheet.js';

export const PORT = 5174;
/** Largest request body in bytes. Chosen: 50 MB. */
export const MAX_BODY = 50 * 1024 * 1024;

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

export interface AppOptions {
  /** Parts folder to serve. Set by `fix-ui <parts-dir>`. Also the folder Continue writes to. */
  dir?: string;
  /** Sheet to open at start. Set by `fix-ui --sheet <image> <out-dir>`, with dir as out-dir. */
  sheetPath?: string;
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function send(res: http.ServerResponse, status: number, body: string | Buffer, type = 'application/json'): void {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

async function readBody(req: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of req) {
    n += (c as Buffer).length;
    if (n > MAX_BODY) throw new HttpError(413, 'body too large');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, any>> {
  const text = (await readBody(req)).toString('utf8');
  try { return text ? JSON.parse(text) : {}; } catch { throw new HttpError(400, 'invalid JSON'); }
}

function parseFlags(v: unknown): Flags {
  const f = (v ?? {}) as Partial<Flags>;
  return { trimMouthFlicks: f.trimMouthFlicks === true, cleanMouthInterior: f.cleanMouthInterior === true };
}

/** Creates the server (not listening). One session per server. */
export function createApp(options: AppOptions): http.Server {
  let dir = options.dir;
  let session: SheetSession | undefined;
  /** True after Continue (or when started on a parts folder): the UI shows the parts list. */
  let partsReady = !!options.dir && !options.sheetPath && fs.existsSync(options.dir);
  let initial: Promise<void> | undefined;
  if (options.sheetPath) {
    initial = openSheet(fs.readFileSync(options.sheetPath), parseFlags({})).then((s) => { session = s; });
    initial.catch(() => {});
  }
  const need = () => { if (!session) throw new HttpError(409, 'no sheet is open'); return session; };

  async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    const route = `${req.method} ${url.pathname}`;
    await initial;
    if (route === 'GET /api/state') {
      return send(res, 200, JSON.stringify({
        dir: dir ?? null,
        view: session && !partsReady ? 'sheet' : partsReady ? 'parts' : 'empty',
        hasSheet: !!session,
        needsOutDir: !options.sheetPath,
        flags: session?.flags ?? parseFlags({}),
      }));
    }
    if (route === 'GET /api/parts') {
      if (!dir) throw new HttpError(409, 'no parts folder');
      return send(res, 200, JSON.stringify({ dir, parts: await readFolder(dir) }));
    }
    const png = /^GET \/api\/part\/([^/]+)\.png$/.exec(route);
    if (png) {
      if (!dir) throw new HttpError(409, 'no parts folder');
      const id = decodeURIComponent(png[1]);
      if (!isPartId(id) || !listPartIds(dir).includes(id)) throw new HttpError(404, 'no such part');
      return send(res, 200, fs.readFileSync(path.join(dir, `${id}.png`)), 'image/png');
    }
    if (route === 'GET /api/sheet') {
      const s = need();
      return send(res, 200, JSON.stringify({ width: s.width, height: s.height, flags: s.flags, boxes: boxesOf(s) }));
    }
    if (route === 'GET /api/sheet.png') return send(res, 200, await sharp(need().bytes).png().toBuffer(), 'image/png');
    if (route === 'POST /api/sheet/open') {
      const body = await readJson(req);
      const flags = parseFlags(body.flags);
      let bytes: Buffer;
      if (typeof body.data === 'string') {
        bytes = Buffer.from(body.data, 'base64');
        try { await sharp(bytes).metadata(); } catch { throw new HttpError(400, 'the file is not a PNG or JPEG image'); }
      } else bytes = need().bytes;
      session = await openSheet(bytes, flags);
      partsReady = false;
      const s = session;
      return send(res, 200, JSON.stringify({ width: s.width, height: s.height, flags: s.flags, boxes: boxesOf(s) }));
    }
    if (route === 'POST /api/sheet/continue') {
      const body = await readJson(req);
      const s = need();
      // With --sheet the out-dir is fixed. Otherwise the UI sends the output folder.
      const out = options.sheetPath ? options.dir : typeof body.outDir === 'string' && body.outDir.trim() ? path.resolve(body.outDir.trim()) : undefined;
      if (!out) throw new HttpError(400, 'no output folder');
      if (fs.existsSync(path.join(out, 'parts.json')) && body.overwrite !== true) throw new HttpError(409, `${out} already holds parts.json`);
      if (!Array.isArray(body.edits ?? [])) throw new HttpError(400, 'edits must be a list');
      try { await continueSheet(s, (body.edits ?? []) as Edit[], out); } catch (e) {
        if (e instanceof EditError) throw new HttpError(400, e.message);
        throw e;
      }
      dir = out;
      partsReady = true;
      return send(res, 200, JSON.stringify({ dir, parts: await readFolder(dir) }));
    }
    throw new HttpError(404, 'not found');
  }

  function staticFile(res: http.ServerResponse, pathname: string): void {
    const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
    const file = path.resolve(DIST, rel);
    if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return send(res, 404, 'not found. Run `npm run build` in packages/fix-ui first.', 'text/plain');
    }
    send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] ?? 'application/octet-stream');
  }

  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const run = url.pathname.startsWith('/api/') ? api(req, res, url) : Promise.resolve(staticFile(res, url.pathname));
    run.catch((e) => {
      if (e instanceof HttpError) return send(res, e.status, JSON.stringify({ error: e.message }));
      console.error(e);
      send(res, 500, JSON.stringify({ error: (e as Error).message }));
    });
  });
}
