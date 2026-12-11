import { launch } from '../../lib/browser.mjs';
import { serve } from '../../lib/serve.mjs';
import { spawn } from 'node:child_process';
const FPS = 30, DUR = 8, W = 1280, H = 720;
const { server, url } = await serve(new URL('./dist', import.meta.url).pathname);
const b = await launch();
const page = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.text()));
await page.goto(url + '/index.html');
await page.waitForFunction(() => window.__ready, null, { timeout: 30000, polling: 100 });
console.log('animations:', await page.evaluate(() => window.__anims));
const ff = spawn('bin/ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', 'clips/pip-rigby.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
const n = FPS * DUR; const t0 = Date.now();
for (let i = 0; i < n; i++) {
  const png = await page.evaluate((i) => {
    if (i === 0) window.__play('idle', true, 0);
    if (i === 60) window.__play('wave', false, 0.25);
    if (i === 140) window.__play('march', true, 0.25);
    return window.__step(1 / 30, { x: 0, y: 700, zoom: 0.45 });
  }, i);
  ff.stdin.write(Buffer.from(png, 'base64'));
}
ff.stdin.end(); await new Promise((r) => ff.on('close', r));
await b.close(); server.close(); console.log(`rendered ${n} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
