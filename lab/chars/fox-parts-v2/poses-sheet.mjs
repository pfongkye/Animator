// Contact sheet of selected rendered poses. Usage: node chars/fox-parts-v2/poses-sheet.mjs [posesDir] [out.png]
import sharp from 'sharp';
const dir = process.argv[2] ?? 'chars/fox-parts-v2/poses', out = process.argv[3] ?? 'chars/fox-parts-v2/poses-sheet.png';
const names = ['rest', 'turn-m30', 'turn-p30', 'nod-15', 'blink', 'gaze', 'mouth-open-0.6-form-0', 'mouth-open-1-form-0'];
const cell = 360, cols = 4, comps = [];
for (const [i, n] of names.entries()) comps.push({ input: await sharp(`${dir}/${n}.png`).resize(cell, cell, { fit: 'contain', background: '#f4f4f8' }).png().toBuffer(), left: (i % cols) * cell, top: Math.floor(i / cols) * cell });
await sharp({ create: { width: cols * cell, height: 2 * cell, channels: 4, background: '#f4f4f8' } }).composite(comps).png().toFile(out);
console.log(out);
