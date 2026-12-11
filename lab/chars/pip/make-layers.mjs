// A deliberately simple, flat-vector test character ("Pip"), split into same-size transparent PNG layers.
import { launch } from '../../lib/browser.mjs';
import fs from 'node:fs';
const W = 1024, H = 1536, cx = 512;
const skin = '#f2c9a5', skinD = '#d9a47f', hair = '#5a3a24', shirt = '#2fa59a', pants = '#35405e', shoe = '#c9503c', ink = '#2a2020';
const hx = cx, hy = 400; // head centre
const layers = {
  hair_back: `<path d="M${hx-215} ${hy+10} C${hx-240} ${hy-230} ${hx+240} ${hy-230} ${hx+215} ${hy+10} C${hx+225} ${hy+170} ${hx+170} ${hy+250} ${hx+140} ${hy+260} L${hx-140} ${hy+260} C${hx-170} ${hy+250} ${hx-225} ${hy+170} ${hx-215} ${hy+10}Z" fill="${hair}"/>`,
  leg_R: `<rect x="${cx-120}" y="930" width="100" height="400" rx="40" fill="${pants}"/><path d="M${cx-135} 1310 h135 v50 a30 30 0 0 1 -30 30 h-80 a45 45 0 0 1 -45 -45z" fill="${shoe}"/>`,
  leg_L: `<rect x="${cx+20}" y="930" width="100" height="400" rx="40" fill="${pants}"/><path d="M${cx+0} 1310 h135 a45 45 0 0 1 -45 45 v35 h-80 a30 30 0 0 1 -30 -30z" fill="${shoe}" transform="translate(0 0)"/>`,
  body: `<path d="M${cx-130} 640 q130 -40 260 0 l30 340 h-320z" fill="${shirt}"/><rect x="${cx-35}" y="590" width="70" height="70" fill="${skin}"/><rect x="${cx-165}" y="940" width="330" height="60" rx="20" fill="${pants}"/>`,
  arm_R: `<rect x="${cx-250}" y="650" width="85" height="330" rx="42" fill="${shirt}" transform="rotate(8 ${cx-205} 660)"/><circle cx="${cx-243}" cy="1010" r="48" fill="${skin}"/>`,
  arm_L: `<rect x="${cx+165}" y="650" width="85" height="330" rx="42" fill="${shirt}" transform="rotate(-8 ${cx+205} 660)"/><circle cx="${cx+243}" cy="1010" r="48" fill="${skin}"/>`,
  face: `<ellipse cx="${hx}" cy="${hy}" rx="175" ry="195" fill="${skin}"/><ellipse cx="${hx-178}" cy="${hy+10}" rx="26" ry="40" fill="${skinD}"/><ellipse cx="${hx+178}" cy="${hy+10}" rx="26" ry="40" fill="${skinD}"/><ellipse cx="${hx-175}" cy="${hy+60}" rx="0" ry="0"/>`,
  eye_R: `<ellipse cx="${hx-75}" cy="${hy-5}" rx="48" ry="40" fill="#fff" stroke="${ink}" stroke-width="5"/>`,
  eye_L: `<ellipse cx="${hx+75}" cy="${hy-5}" rx="48" ry="40" fill="#fff" stroke="${ink}" stroke-width="5"/>`,
  iris_R: `<circle cx="${hx-75}" cy="${hy-3}" r="26" fill="#3b7dd8"/><circle cx="${hx-75}" cy="${hy-3}" r="12" fill="${ink}"/><circle cx="${hx-67}" cy="${hy-12}" r="6" fill="#fff"/>`,
  iris_L: `<circle cx="${hx+75}" cy="${hy-3}" r="26" fill="#3b7dd8"/><circle cx="${hx+75}" cy="${hy-3}" r="12" fill="${ink}"/><circle cx="${hx+83}" cy="${hy-12}" r="6" fill="#fff"/>`,
  brow_R: `<path d="M${hx-125} ${hy-70} q50 -28 100 -4" stroke="${hair}" stroke-width="14" fill="none" stroke-linecap="round"/>`,
  brow_L: `<path d="M${hx+25} ${hy-74} q50 -24 100 4" stroke="${hair}" stroke-width="14" fill="none" stroke-linecap="round"/>`,
  nose: `<path d="M${hx-8} ${hy+30} q-14 28 6 32 q22 0 10 -30" stroke="${skinD}" stroke-width="8" fill="none" stroke-linecap="round"/>`,
  mouth: `<path d="M${hx-55} ${hy+105} q55 40 110 0" stroke="${ink}" stroke-width="9" fill="none" stroke-linecap="round"/>`,
  mouth_open: `<path d="M${hx-60} ${hy+98} q60 -10 120 0 q-8 70 -60 70 q-52 0 -60 -70z" fill="#8a2a30" stroke="${ink}" stroke-width="7"/><path d="M${hx-30} ${hy+150} q30 -22 60 0 q-12 20 -30 20 q-18 0 -30 -20z" fill="#e0707a"/>`,
  hair_front: `<path d="M${hx-195} ${hy-40} C${hx-210} ${hy-260} ${hx+210} ${hy-260} ${hx+195} ${hy-40} C${hx+150} ${hy-120} ${hx+60} ${hy-150} ${hx} ${hy-110} C${hx-60} ${hy-150} ${hx-150} ${hy-120} ${hx-195} ${hy-40}Z" fill="${hair}"/>`,
};
const b = await launch();
const page = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
for (const [name, svg] of Object.entries(layers)) {
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${svg}</svg>`);
  await page.screenshot({ path: `chars/pip/layers/${name}.png`, omitBackground: true });
}
// flattened preview
const order = ['hair_back','leg_R','leg_L','body','arm_R','arm_L','face','eye_R','eye_L','iris_R','iris_L','brow_R','brow_L','nose','mouth','hair_front'];
await page.setContent(`<style>html,body{margin:0;background:#cfe8d5}</style><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${order.map((n)=>layers[n]).join('')}</svg>`);
await page.screenshot({ path: 'chars/pip/preview.png' });
await b.close();
console.log(fs.readdirSync('chars/pip/layers').join(' '));
