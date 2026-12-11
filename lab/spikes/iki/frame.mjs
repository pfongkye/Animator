import { launch } from '../../lib/browser.mjs';
import { serve } from '../../lib/serve.mjs';
import fs from 'node:fs';
const { server, url } = await serve(new URL('./dist', import.meta.url).pathname);
const b = await launch();
const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.type(), m.text()));
await page.goto(url + '/index.html');
await page.waitForFunction(() => window.__ready, null, { timeout: 30000, polling: 100 });
for (const [name, t] of [['a', 0.5], ['b', 1.0]]) {
  const png = await page.evaluate((t) => window.__step(t), t);
  fs.writeFileSync(`spikes/iki/test-${name}.png`, Buffer.from(png, 'base64'));
}
await b.close(); server.close(); console.log('ok');
