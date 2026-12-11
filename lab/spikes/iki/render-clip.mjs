import { launch } from '../../lib/browser.mjs';
import { serve } from '../../lib/serve.mjs';
import { spawn } from 'node:child_process';
const FPS = 30, DUR = 6.6, W = 1280, H = 720;
const { server, url } = await serve(new URL('./dist', import.meta.url).pathname);
const b = await launch();
const page = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(url + '/index.html');
await page.waitForFunction(() => window.__ready, null, { timeout: 30000, polling: 100 });
// RGBA PNG frames over a flat background, plus the Kokoro voice delayed by 0.5 s
const ff = spawn('bin/ffmpeg', ['-y', '-loglevel', 'error',
  '-f', 'lavfi', '-i', `color=c=0xcfe8d5:s=${W}x${H}:r=${FPS}`,
  '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
  '-i', 'spikes/audio/kit-line.wav',
  '-filter_complex', '[0][1]overlay=shortest=1,format=yuv420p[v];[2]adelay=500|500,apad[a]',
  '-map', '[v]', '-map', '[a]', '-t', String(DUR), '-c:v', 'libx264', '-crf', '18', '-c:a', 'aac', '-b:a', '160k',
  'clips/iki-talking.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
const n = Math.round(FPS * DUR);
const t0 = Date.now();
for (let i = 0; i < n; i++) {
  const png = await page.evaluate((i) => {
    const t = i / 30, m = window.__motion;
    if (i === 6) m.playMotion('Wave', 0);
    if (i === 12) m.playExpression('smile');
    if (i === 90) m.playMotion('Nod', 0);
    if (i === 150) m.playExpression('laugh');
    // slow push-in from a wide to a medium shot (model units, origin centre, +y up)
    const k = Math.min(1, t / 6), e = k * k * (3 - 2 * k), h = 3000 - 1500 * e;
    window.__setView({ x: 0, y: 400 + 700 * e, width: (h * 16) / 9, height: h });
    return window.__step(t);
  }, i);
  ff.stdin.write(Buffer.from(png, 'base64'));
}
ff.stdin.end();
await new Promise((r) => ff.on('close', r));
await b.close(); server.close();
console.log(`rendered ${n} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
