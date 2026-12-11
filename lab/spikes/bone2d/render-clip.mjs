// Deterministic frame renderer: steps the Bone 2D player at a fixed fps and pipes PNG frames to ffmpeg.
import { launch } from '../../lib/browser.mjs';
import { serve } from '../../lib/serve.mjs';
import { spawn } from 'node:child_process';
const W = 1280, H = 720, FPS = 30, DUR = 6;
const { server, url } = await serve(new URL('./kit', import.meta.url).pathname);
const b = await launch();
const page = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(url + '/index.html');
await page.waitForFunction(() => 'hero' in window);
await page.evaluate(([W, H]) => {
  const c = document.getElementById('game'); c.width = W; c.height = H;
  document.querySelector('nav').remove();
}, [W, H]);
const names = await page.evaluate(() => window.hero.animations);
console.log('animations:', names);
// Stop the page's own rAF loop influence by driving time ourselves.
await page.evaluate(async ([W, H]) => {
  const p = await import('./bone2d.js');
  const canvas = document.getElementById('game');
  const view = p.createView(canvas, { background: [0.55, 0.78, 0.92, 1] });
  const hero = await p.loadCharacter('./kit.json');
  window.__s = { p, view, hero, canvas, t: 0 };
  hero.play('walk', { loop: true }); hero.update(0);
}, [W, H]);
const ff = spawn('bin/ffmpeg', ['-y', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', 'clips/bone2d-fox.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
const frames = FPS * DUR;
for (let i = 0; i < frames; i++) {
  const t = i / FPS;
  const png = await page.evaluate(([t, W, H, FPS]) => {
    const { view, hero, canvas } = window.__s;
    if (Math.abs(t - 3) < 1e-6) hero.play('wave', { loop: true, mix: 0.25 });
    hero.update(1 / FPS);
    const x = t < 3 ? -380 + t * 190 : 190;
    hero.x = x; hero.y = -220; hero.scaleX = 1.3; hero.scaleY = 1.3;
    view.draw(hero, { x: 0, y: 0, zoom: 1 });
    return canvas.toDataURL('image/png').split(',')[1];
  }, [t, W, H, FPS]);
  ff.stdin.write(Buffer.from(png, 'base64'));
}
ff.stdin.end();
await new Promise((r) => ff.on('close', r));
await b.close(); server.close();
console.log('done');
