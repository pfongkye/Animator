// Contact sheet of the cut parts on a dark backdrop (fringe check). Usage: node chars/fox-parts-v2/contact-sheet.mjs [partsDir] [out.png]
import sharp from 'sharp';
import fs from 'node:fs';
const dir = process.argv[2] ?? 'chars/fox-parts-v2/parts', out = process.argv[3] ?? 'chars/fox-parts-v2/parts-sheet.png';
const names = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
const cell = 340, cols = 4, rows = Math.ceil(names.length / cols);
const comps = [];
for (const [i, n] of names.entries()) {
  const img = await sharp(`${dir}/${n}`).resize(cell - 20, cell - 20, { fit: 'inside' }).png().toBuffer();
  const m = await sharp(img).metadata();
  comps.push({ input: img, left: (i % cols) * cell + ((cell - m.width) >> 1), top: Math.floor(i / cols) * cell + ((cell - m.height) >> 1) });
}
await sharp({ create: { width: cols * cell, height: rows * cell, channels: 4, background: '#1a1a22' } }).composite(comps).png().toFile(out);
console.log(out, names.join(' '));
