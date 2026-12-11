// Closes two ~37 px gaps in the fox's jaw outline (canvas px, 1100 wide) so the head and the chest are
// separated by a drawn line. Draws only in the outline's own colour. Writes picture-patched.png.
import { launch } from '../../lib/browser.mjs';
import fs from 'node:fs';
const S = 1024 / 1100;
const b = await launch(); const page = await b.newPage();
const jpg = fs.readFileSync('chars/fox/picture.jpg').toString('base64');
const out = await page.evaluate(async ([jpg, S]) => {
  const img = new Image(); img.src = 'data:image/jpeg;base64,' + jpg; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  // sample the outline colour at the thickest part of the chin arc (darkest pixel in a small window)
  const win = x.getImageData(Math.round(550 * S) - 6, Math.round(776 * S) - 6, 12, 12).data;
  let best = [255, 255, 255], bl = 1e9;
  for (let i = 0; i < win.length; i += 4) { const l = win[i] + win[i + 1] + win[i + 2]; if (l < bl) { bl = l; best = [win[i], win[i + 1], win[i + 2]]; } }
  x.strokeStyle = `rgb(${best.join(',')})`; x.lineWidth = 3.2; x.lineCap = 'round';
  const seg = (a, b2) => { x.beginPath(); x.moveTo(a[0] * S, a[1] * S); x.lineTo(b2[0] * S, b2[1] * S); x.stroke(); };
  seg([459, 771], [498, 760]); seg([602, 760], [641, 771]);
  return { png: c.toDataURL('image/png').split(',')[1], color: best };
}, [jpg, S]);
fs.writeFileSync('chars/fox/picture-patched.png', Buffer.from(out.png, 'base64'));
console.log('outline colour', out.color);
await b.close();
