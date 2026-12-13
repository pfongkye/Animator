import path from 'node:path';
import sharp from 'sharp';
import { loadPng } from './check-dir.js';
import { limitTeeth } from './mouth-fixes.js';

/** Rewrites mouth_interior.png in `partsDir` with the teeth band limited (see `limitTeeth`). Returns the number of pixels changed. */
export async function fixTeethDir(partsDir: string): Promise<number> {
  const file = path.join(partsDir, 'mouth_interior.png');
  const img = await loadPng(file);
  const n = limitTeeth({ rgba: img.rgba, w: img.width, h: img.height, x0: 0, y0: 0 });
  if (n) await sharp(Buffer.from(img.rgba), { raw: { width: img.width, height: img.height, channels: 4 } }).png().toFile(file);
  return n;
}
