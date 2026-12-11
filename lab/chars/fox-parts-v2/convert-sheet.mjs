// Convert the round 5 parts sheet JPEG to lossless PNG and check raw pixel equality.
// Usage: node convert-sheet.mjs <in.jpg> <out.png>
import sharp from 'sharp';
import fs from 'node:fs';

const [inp, out] = process.argv.slice(2);
const dec = async (p) => sharp(p).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const a = await dec(inp);
await sharp(inp).removeAlpha().png({ compressionLevel: 9 }).toFile(out);
const b = await dec(out);
const equal = a.data.equals(b.data) && a.info.width === b.info.width && a.info.height === b.info.height && a.info.channels === b.info.channels;
console.log(`input: ${inp} ${a.info.width}x${a.info.height} ch=${a.info.channels} bytes=${fs.statSync(inp).size}`);
console.log(`output: ${out} ${b.info.width}x${b.info.height} ch=${b.info.channels} bytes=${fs.statSync(out).size}`);
console.log(`raw pixel equality: ${equal ? 'PASS' : 'FAIL'}`);
process.exit(equal ? 0 : 1);
