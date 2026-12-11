// Stand-in for the "generated open mouth" step: an open smile drawn by hand as SVG, in the picture's own
// outline colour, positioned on the fox's mouth (canvas px, 1100x1100). A real run would use an image model.
import { launch } from '../../lib/browser.mjs';
const ink = '#241a1a';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="1100" viewBox="0 0 1100 1100">
  <defs><clipPath id="m"><path id="op" d="M436 676 C466 690 520 698 550 699 C580 698 634 690 664 676 C652 735 606 764 550 764 C494 764 448 735 436 676Z"/></clipPath></defs>
  <path d="M436 676 C466 690 520 698 550 699 C580 698 634 690 664 676 C652 735 606 764 550 764 C494 764 448 735 436 676Z" fill="#4a1a1c"/>
  <g clip-path="url(#m)"><ellipse cx="550" cy="760" rx="62" ry="30" fill="#e0707a"/><path d="M470 690 Q550 712 630 690 L630 676 L470 676Z" fill="#fbefdc"/></g>
  <path d="M436 676 C466 690 520 698 550 699 C580 698 634 690 664 676 C652 735 606 764 550 764 C494 764 448 735 436 676Z" fill="none" stroke="${ink}" stroke-width="7" stroke-linejoin="round"/>
  <path d="M428 672 q8 -10 20 -6 M672 672 q-8 -10 -20 -6" stroke="${ink}" stroke-width="7" fill="none" stroke-linecap="round"/>
</svg>`;
const b = await launch(); const p = await (await b.newContext({ viewport: { width: 1100, height: 1100 } })).newPage();
await p.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg}`);
await p.screenshot({ path: 'chars/fox/layers/mouth_open.png', omitBackground: true });
await b.close(); console.log('ok');
