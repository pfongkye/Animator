// Hand-drawn stand-in for Iki's generated lip set (iki-character SKILL.md, mouth_keyed / mouth_interior prompts).
// mouth_keyed.png: open mouth, one closed outline, inside flat #00FF00, lower lip a soft shade with no outline.
// mouth_interior.png: cavity (mid red-brown), wide white upper-teeth band, pink tongue, no outline.
import { launch } from '../../lib/browser.mjs';
const W = 600, H = 340, ink = '#241a1a';
// Upper line: the fox's smile, corner to corner, a slight cusp in the middle (no flicks past the corners).
const upper = 'M60 70 C130 150 220 172 300 158 C380 172 470 150 540 70';
const lower = 'C505 250 400 300 300 300 C200 300 95 250 60 70';
const opening = `${upper} ${lower}Z`;
const keyed = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><filter id="soft"><feGaussianBlur stdDeviation="5"/></filter></defs>
  <path d="M120 230 C190 330 410 330 480 230 C440 300 360 322 300 322 C240 322 160 300 120 230Z" fill="#ecd3b6" filter="url(#soft)"/>
  <path d="${opening}" fill="#00FF00"/>
  <path d="${opening}" fill="none" stroke="${ink}" stroke-width="12" stroke-linejoin="round"/>
</svg>`;
const interior = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <path d="M40 40 C140 20 460 20 560 40 C540 230 420 310 300 310 C180 310 60 230 40 40Z" fill="#7a2a2c"/>
  <path d="M40 40 C140 20 460 20 560 40 L555 120 C440 140 160 140 45 120Z" fill="#fbf8f2"/>
  <ellipse cx="300" cy="290" rx="170" ry="80" fill="#e88a92"/>
</svg>`;
const b = await launch(); const p = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
for (const [name, svg] of [['mouth_keyed', keyed], ['mouth_interior', interior]]) {
  await p.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg}`);
  await p.screenshot({ path: `chars/fox/parts/${name}.png`, omitBackground: true });
}
await p.setContent(`<style>html,body{margin:0;background:#fbefdc;display:flex;gap:20px}</style>${keyed}${interior}`);
await p.setViewportSize({ width: W * 2 + 20, height: H });
await p.screenshot({ path: 'chars/fox/parts/lipset-preview.png' });
await b.close(); console.log('ok');
