// Render one talking clip. Usage: node spikes/iki/render-animate.mjs <site-dir> <audio.wav> <out.mp4> <seconds>
// <site-dir> holds index.html, page.js, cues.json and model.iki (written by packages/animate). Run from lab/.
// Same camera and gestures as render-fox-parts-v3.mjs. Gestures are placed by time and dropped when the clip is shorter.
import { launch } from '../../lib/browser.mjs';
import { serve } from '../../lib/serve.mjs';
import { spawn } from 'node:child_process';
import path from 'node:path';
const [siteDir, audio, outFile, secs] = process.argv.slice(2);
const FPS = 30, DUR = Number(secs), W = 1280, H = 720;
if (!siteDir || !audio || !outFile || !(DUR > 0)) { console.error('usage: render-animate.mjs <site-dir> <audio.wav> <out.mp4> <seconds>'); process.exit(2); }
const { server, url } = await serve(path.resolve(siteDir));
const b = await launch();
const page = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.text()));
await page.goto(url + '/index.html?model=model.iki');
await page.waitForFunction(() => window.__ready, null, { timeout: 30000, polling: 100 });
const ff = spawn(path.resolve('bin/ffmpeg'), ['-y', '-loglevel', 'error',
  '-f', 'lavfi', '-i', `color=c=0xbfe0ee:s=${W}x${H}:r=${FPS}`,
  '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-i', path.resolve(audio),
  '-filter_complex', '[0][1]overlay=shortest=1,format=yuv420p[v];[2]adelay=500|500,apad[a]',
  '-map', '[v]', '-map', '[a]', '-t', String(DUR), '-c:v', 'libx264', '-crf', '18', '-c:a', 'aac', path.resolve(outFile)], { stdio: ['pipe', 'inherit', 'inherit'] });
const closed = new Promise((r) => ff.on('close', r));
const n = Math.round(FPS * DUR);
for (let i = 0; i < n; i++) {
  const png = await page.evaluate((i) => {
    const t = i / 30, m = window.__motion;
    if (i === 12) m.playExpression('smile');
    if (i === 90) m.playMotion('Nod', 0);
    if (i === 130) m.playMotion('Tilt', 0);
    if (i === 150) m.playExpression('laugh');
    const k = Math.min(1, t / 6), e = k * k * (3 - 2 * k), h = 1150 - 400 * e;
    window.__setView({ x: 0, y: 25 + 60 * e, width: (h * 16) / 9, height: h });
    return window.__step(t);
  }, i);
  ff.stdin.write(Buffer.from(png, 'base64'));
}
ff.stdin.end();
const code = await closed;
await b.close(); server.close();
if (code !== 0) { console.error(`ffmpeg exited with ${code}`); process.exit(1); }
console.log(`done ${n} frames`);
