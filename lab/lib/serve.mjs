import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
const TYPES = { html:'text/html', js:'text/javascript', mjs:'text/javascript', json:'application/json', png:'image/png', css:'text/css', wasm:'application/wasm', jpg:'image/jpeg', svg:'image/svg+xml', mp3:'audio/mpeg', wav:'audio/wav' };
export function serve(root, port = 0) {
  const server = http.createServer(async (req, res) => {
    try {
      let p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if ((await stat(p).catch(() => null))?.isDirectory()) p = path.join(p, 'index.html');
      const body = await readFile(p);
      res.writeHead(200, { 'content-type': TYPES[p.split('.').pop()] ?? 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}` })));
}
