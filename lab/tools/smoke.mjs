import chromium from '@sparticuz/chromium';
import { chromium as pw } from 'playwright-core';
const b = await pw.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'], headless: true });
const p = await b.newPage();
await p.setContent('<canvas id=c></canvas>');
const r = await p.evaluate(()=>{const g=document.getElementById('c').getContext('webgl2');return g?g.getParameter(g.VERSION):'no webgl2'});
console.log('webgl2:', r, '| ua:', await p.evaluate(()=>navigator.userAgent));
await b.close();
