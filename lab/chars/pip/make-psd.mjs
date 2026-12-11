import fs from 'node:fs';
import { PNG } from 'pngjs';
import { writePsd } from 'ag-psd';
const order = ['hair_back','leg_R','leg_L','body','arm_R','arm_L','face','eye_R','eye_L','iris_R','iris_L','brow_R','brow_L','nose','mouth','mouth_open','hair_front'];
const children = order.map((n) => {
  const png = PNG.sync.read(fs.readFileSync(`chars/pip/layers/${n}.png`));
  return { name: n, left: 0, top: 0, right: png.width, bottom: png.height, imageData: { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) } };
});
const psd = { width: 1024, height: 1536, children };
fs.writeFileSync('chars/pip/pip.psd', Buffer.from(writePsd(psd, { generateThumbnail: false })));
console.log('psd', fs.statSync('chars/pip/pip.psd').size, 'bytes,', children.length, 'layers');
