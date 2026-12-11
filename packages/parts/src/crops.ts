import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { DetectResult } from './types.js';

/** Writes parts.json and one `<id>.png` per part to outDir. */
export async function writeResult(outDir: string, result: DetectResult): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'parts.json'), JSON.stringify(result.parts, null, 2) + '\n');
  for (const c of result.crops) {
    await sharp(c.rgba, { raw: { width: c.width, height: c.height, channels: 4 } })
      .png()
      .toFile(path.join(outDir, `${c.id}.png`));
  }
}
