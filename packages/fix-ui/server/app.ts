import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { approve, ApprovalError, clearApproved, currentFailures, readApproved } from './approval.js';
import { checksText, checkWith, isPartId, listPartIds, readFolder } from './folder.js';
import { ikiInstalled } from './iki.js';
import { LayoutError, layoutPath, readLayout, writeLayout } from './layout.js';
import { createPipeline } from './pipeline.js';
import { finish, previewFix, previewRedraw, proposalsFor, ProposalError, type StoredPreview } from './proposals.js';
import { GeminiRedraw } from '../../parts/src/redraw/gemini.js';
import { StubRedraw, type Redraw } from '../../parts/src/redraw/redraw.js';
import { applyEdits, boxesOf, continueSheet, EditError, openSheet, type Edit, type Flags, type SheetSession } from './sheet.js';

export const PORT = 5174;
/** Largest request body in bytes. Chosen: 50 MB. */
export const MAX_BODY = 50 * 1024 * 1024;
/** Largest part image a save accepts, in pixels. Chosen: 50 million. */
export const MAX_SAVE_PIXELS = 50_000_000;

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

/** The lab folder (Iki and lib/iki-tool.mjs live here). */
export const LAB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'lab');

export interface AppOptions {
  /** Lab folder that holds Iki. Default: lab/ of this repository. Tests point it at a missing folder to run without Iki. */
  ikiRoot?: string;
  /** Parts folder to serve. Set by `fix-ui <parts-dir>`. Also the folder Continue writes to. */
  dir?: string;
  /** Sheet to open at start. Set by `fix-ui --sheet <image> <out-dir>`, with dir as out-dir. */
  sheetPath?: string;
  /** Redraw used by AI-guided mode. Default: StubRedraw when `offline` is set or GEMINI_API_KEY is unset, else GeminiRedraw. */
  redraw?: Redraw;
  /** Use StubRedraw (recorded drawings, no network). Set by `fix-ui --offline`. */
  offline?: boolean;
  /** Reference image that a redraw attaches. Default: reference.png or reference.jpg in the parts folder, else the sheet, else the part itself. */
  reference?: string;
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

/** Decodes the PNG of a save. Throws HttpError 400 when the bytes are not a PNG within the size limit. */
async function decodeSave(data: unknown): Promise<{ png: Buffer; image: { rgba: Uint8Array; width: number; height: number } }> {
  if (typeof data !== 'string' || !data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new HttpError(400, 'data must be a base64 PNG');
  const png = Buffer.from(data, 'base64');
  try {
    const input = sharp(png, { limitInputPixels: MAX_SAVE_PIXELS });
    if ((await input.metadata()).format !== 'png') throw new Error('not png');
    const { data: raw, info } = await input.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.width < 1 || info.height < 1) throw new Error('empty');
    return { png, image: { rgba: new Uint8Array(raw), width: info.width, height: info.height } };
  } catch { throw new HttpError(400, `the data is not a PNG image of at most ${MAX_SAVE_PIXELS} pixels`); }
}

function parseFlags(v: unknown): Flags {
  const f = (v ?? {}) as Partial<Flags>;
  return { trimMouthFlicks: f.trimMouthFlicks === true, cleanMouthInterior: f.cleanMouthInterior === true };
}

/** True when the folder has parts.json or a part PNG. */
function holdsParts(dir: string): boolean {
  return fs.existsSync(path.join(dir, 'parts.json')) || (fs.existsSync(dir) && listPartIds(dir).length > 0);
}

/**
 * Host and Origin allow-list. The server answers only requests addressed to this server on
 * localhost, 127.0.0.1 or [::1] at its own port, and only from a page on the same address.
 * This stops DNS rebinding and cross-site requests. It is not authentication.
 */
function allowed(req: http.IncomingMessage): HttpError | undefined {
  const port = req.socket.localPort;
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`];
  if (!hosts.includes(String(req.headers.host))) return new HttpError(403, 'bad Host header');
  const origin = req.headers.origin;
  if (origin !== undefined && !hosts.some((h) => origin === `http://${h}`)) return new HttpError(403, 'bad Origin header');
  if (req.method === 'POST' && !/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) {
    return new HttpError(415, 'Content-Type must be application/json');
  }
  return undefined;
}

/** Creates the server (not listening). One session per server. */
export function createApp(options: AppOptions): http.Server {
  let dir = options.dir;
  let session: SheetSession | undefined;
  /** True after Continue (or when started on a parts folder): the UI shows the parts list. */
  let partsReady = !!options.dir && !options.sheetPath && fs.existsSync(options.dir);
  let initial: Promise<void> | undefined;
  /** Why the --sheet file could not be opened. Only /api/state reports it. */
  let initError: string | undefined;
  if (options.sheetPath) {
    initial = openSheet(fs.readFileSync(options.sheetPath), parseFlags({}))
      .then((s) => { session = s; })
      .catch((e) => { initError = (e as Error).message; });
  }
  const redraw: Redraw = options.redraw ?? (options.offline || !process.env.GEMINI_API_KEY ? new StubRedraw() : new GeminiRedraw());
  const redrawName = options.redraw ? options.redraw.constructor.name : redraw instanceof StubRedraw ? 'StubRedraw' : 'GeminiRedraw';
  /** Results of preview routes, written only by Accept. */
  const previews = new Map<string, StoredPreview>();
  const referenceFor = (d: string, id: string): string => {
    const candidates = [options.reference, ...['reference.png', 'reference.jpg', 'reference.jpeg'].map((f) => path.join(d, f)), options.sheetPath, path.join(d, `${id}.png`)];
    return candidates.find((f): f is string => !!f && fs.existsSync(f))!;
  };
  const pipeline = createPipeline({ ikiRoot: options.ikiRoot ?? LAB_DIR });
  const needDir = (): string => { if (!dir) throw new HttpError(409, 'no parts folder'); return dir; };
  const need = () => { if (!session) throw new HttpError(409, 'no sheet is open'); return session; };

  /** The save path of the editor and of Accept. Checks first: nothing is written when the folder cannot be read or checked. */
  async function writePart(id: string, png: Buffer, image: { rgba: Uint8Array; width: number; height: number }) {
    const { checks, parts } = await checkWith(dir!, id, image);
    const file = path.join(dir!, `${id}.png`);
    try { fs.copyFileSync(file, path.join(dir!, `${id}.orig.png`), fs.constants.COPYFILE_EXCL); } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    fs.writeFileSync(`${file}.tmp`, png);
    fs.renameSync(`${file}.tmp`, file);
    fs.writeFileSync(path.join(dir!, 'checks.json'), checksText(checks));
    clearApproved(dir!); // an edit voids the approval and its waivers
    return { dir, parts, pipeline: await pipeline.run(dir!) };
  }

  async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    const route = `${req.method} ${url.pathname}`;
    await initial;
    if (route === 'GET /api/state') {
      return send(res, 200, JSON.stringify({
        dir: dir ?? null,
        view: session && !partsReady ? 'sheet' : partsReady ? 'parts' : 'empty',
        hasSheet: !!session,
        needsOutDir: !options.sheetPath,
        redraw: redrawName,
        flags: session?.flags ?? parseFlags({}),
        ...(initError ? { error: initError } : {}),
      }));
    }
    if (route === 'GET /api/parts') {
      if (!dir) throw new HttpError(409, 'no parts folder');
      return send(res, 200, JSON.stringify({ dir, parts: await readFolder(dir) }));
    }
    const partId = (raw: string): string => {
      if (!dir) throw new HttpError(409, 'no parts folder');
      let id: string;
      try { id = decodeURIComponent(raw); } catch { throw new HttpError(400, 'bad URL encoding'); }
      if (!isPartId(id)) throw new HttpError(400, 'bad part id');
      if (!listPartIds(dir).includes(id)) throw new HttpError(404, 'no such part');
      return id;
    };
    const orig = /^GET \/api\/part\/([^/]+)\.orig\.png$/.exec(route);
    if (orig) {
      const file = path.join(dir ?? '', `${partId(orig[1])}.orig.png`);
      if (!fs.existsSync(file)) throw new HttpError(404, 'no original saved yet');
      return send(res, 200, fs.readFileSync(file), 'image/png');
    }
    const rgba = /^GET \/api\/part\/([^/]+)\/rgba$/.exec(route);
    if (rgba) {
      // Exact straight RGBA bytes. A canvas cannot give them back without changing semi-transparent pixels.
      const { data, info } = await sharp(path.join(dir ?? '', `${partId(rgba[1])}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-width': String(info.width), 'x-height': String(info.height) });
      return void res.end(data);
    }
    const save = /^POST \/api\/part\/([^/]+)\/save$/.exec(route);
    if (save) {
      const id = partId(save[1]);
      const body = await readJson(req);
      const { png, image } = await decodeSave(body.data);
      return send(res, 200, JSON.stringify(await writePart(id, png, image)));
    }
    if (route === 'GET /api/proposals') {
      const id = partId(url.searchParams.get('part') ?? '');
      const part = (await readFolder(dir!)).find((p) => p.id === id);
      if (!part) throw new HttpError(404, 'no such part');
      return send(res, 200, JSON.stringify({ part: id, label: part.label, redraw: redrawName, proposals: proposalsFor(part) }));
    }
    if (route === 'POST /api/proposal/preview') {
      const body = await readJson(req);
      const id = partId(String(body.part ?? ''));
      const rule = String(body.rule ?? '');
      const part = (await readFolder(dir!)).find((p) => p.id === id);
      const proposal = part && proposalsFor(part).find((p) => p.rule === rule);
      if (!part || !proposal) throw new HttpError(404, 'that part has no such failure');
      try {
        if (proposal.kind === 'pixel-fix') return send(res, 200, JSON.stringify(finish('pixel-fix', await previewFix(dir!, part, rule, body.params ?? {}), previews, id)));
        if (proposal.kind === 'redraw') {
          // The prompt of the client (maybe edited) is what reaches Redraw.redraw.
          if (typeof body.prompt !== 'string' || !body.prompt.trim()) throw new HttpError(400, 'prompt must be a non-empty string');
          return send(res, 200, JSON.stringify(finish('redraw', await previewRedraw(redraw, part, rule, body.prompt, referenceFor(dir!, id)), previews, id)));
        }
      } catch (e) {
        if (e instanceof ProposalError) throw new HttpError(e.status, e.message);
        throw e;
      }
      throw new HttpError(400, 'this failure has no proposal');
    }
    if (route === 'POST /api/proposal/accept') {
      const body = await readJson(req);
      const stored = previews.get(String(body.id ?? ''));
      if (!stored) throw new HttpError(404, 'no such preview, run the preview again');
      const out = await writePart(partId(stored.part), stored.png, stored.image);
      previews.delete(String(body.id));
      return send(res, 200, JSON.stringify(out));
    }
    if (route === 'GET /api/approval') {
      const d = needDir();
      return send(res, 200, JSON.stringify({ approved: readApproved(d), failures: await currentFailures(d) }));
    }
    if (route === 'POST /api/approve') {
      const d = needDir();
      const body = await readJson(req);
      try { return send(res, 200, JSON.stringify({ approved: await approve(d, body.reasons) })); } catch (e) {
        if (e instanceof ApprovalError) throw new HttpError(400, e.message);
        throw e;
      }
    }
    if (route === 'GET /api/layout') {
      const file = layoutPath(needDir());
      if (!file) return send(res, 200, JSON.stringify({ file: null, shape: null, rows: [] }));
      try { const l = readLayout(file); return send(res, 200, JSON.stringify({ ...l, file: path.relative(needDir(), file) })); } catch (e) {
        if (e instanceof LayoutError) throw new HttpError(422, e.message);
        throw e;
      }
    }
    if (route === 'POST /api/layout') {
      const d = needDir();
      const file = layoutPath(d);
      if (!file) throw new HttpError(404, 'no layout.json');
      const body = await readJson(req);
      let l;
      try { l = writeLayout(file, body.layout); } catch (e) {
        if (e instanceof LayoutError) throw new HttpError(400, e.message);
        throw e;
      }
      clearApproved(d); // approved.json holds the sha256 of layout.json
      return send(res, 200, JSON.stringify({ ...l, file: path.relative(d, file), pipeline: await pipeline.run(d) }));
    }
    if (route === 'GET /api/pipeline') return send(res, 200, JSON.stringify({ iki: { installed: ikiInstalled(options.ikiRoot ?? LAB_DIR) }, last: pipeline.last() ?? null }));
    if (route === 'POST /api/pipeline') return send(res, 200, JSON.stringify(await pipeline.run(needDir())));
    if (route === 'GET /api/preview.png') {
      const f = pipeline.previewFile();
      if (!f) throw new HttpError(404, 'no composed preview');
      return send(res, 200, fs.readFileSync(f), 'image/png');
    }
    const png = /^GET \/api\/part\/([^/]+)\.png$/.exec(route);
    if (png) {
      if (!dir) throw new HttpError(409, 'no parts folder');
      let id: string;
      try { id = decodeURIComponent(png[1]); } catch { throw new HttpError(400, 'bad URL encoding'); }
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
      initError = undefined;
      partsReady = false;
      const s = session;
      return send(res, 200, JSON.stringify({ width: s.width, height: s.height, flags: s.flags, boxes: boxesOf(s) }));
    }
    if (route === 'POST /api/sheet/preview') {
      // Boxes after the edits, from the same code Continue runs. The client shows these boxes.
      const body = await readJson(req);
      const s = need();
      if (!Array.isArray(body.edits ?? [])) throw new HttpError(400, 'edits must be a list');
      try {
        const r = applyEdits(s, (body.edits ?? []) as Edit[]);
        return send(res, 200, JSON.stringify({ boxes: boxesOf({ ...s, result: r }) }));
      } catch (e) {
        if (e instanceof EditError) throw new HttpError(400, e.message);
        throw e;
      }
    }
    if (route === 'POST /api/sheet/continue') {
      const body = await readJson(req);
      const s = need();
      // With --sheet the out-dir is fixed. Otherwise the UI sends the output folder.
      const out = options.sheetPath ? options.dir : typeof body.outDir === 'string' && body.outDir.trim() ? path.resolve(body.outDir.trim()) : undefined;
      if (!out) throw new HttpError(400, 'no output folder');
      if (holdsParts(out) && body.overwrite !== true) throw new HttpError(409, `${out} already holds parts`);
      if (!Array.isArray(body.edits ?? [])) throw new HttpError(400, 'edits must be a list');
      try { await continueSheet(s, (body.edits ?? []) as Edit[], out); } catch (e) {
        if (e instanceof EditError) throw new HttpError(400, e.message);
        throw e;
      }
      clearApproved(out); // new parts void an old approval
      dir = out;
      partsReady = true;
      return send(res, 200, JSON.stringify({ dir, parts: await readFolder(dir) }));
    }
    throw new HttpError(404, 'not found');
  }

  function staticFile(res: http.ServerResponse, pathname: string): void {
    let rel = 'index.html';
    if (pathname !== '/') {
      try { rel = decodeURIComponent(pathname.slice(1)); } catch { throw new HttpError(400, 'bad URL encoding'); }
    }
    const file = path.resolve(DIST, rel);
    if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return send(res, 404, 'not found. Run `npm run build` in packages/fix-ui first.', 'text/plain');
    }
    send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] ?? 'application/octet-stream');
  }

  const server = http.createServer((req, res) => {
    const run = (async () => {
      const denied = allowed(req);
      if (denied) throw denied;
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.pathname.startsWith('/api/')) return api(req, res, url);
      staticFile(res, url.pathname);
    })();
    run.catch((e) => {
      if (e instanceof HttpError) return send(res, e.status, JSON.stringify({ error: e.message }));
      console.error(e);
      send(res, 500, JSON.stringify({ error: (e as Error).message }));
    });
  });
  server.on('close', () => pipeline.dispose());
  return server;
}
