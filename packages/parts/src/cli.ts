import { detectPartsWithCrops } from './detect.js';
import { writeResult } from './crops.js';

const USAGE = 'usage: parts detect <sheet> <out-dir>';

export async function main(argv: string[]): Promise<number> {
  const [cmd, sheet, outDir] = argv;
  if (cmd !== 'detect' || !sheet || !outDir) {
    console.error(USAGE);
    return 2;
  }
  try {
    const result = await detectPartsWithCrops(sheet);
    await writeResult(outDir, result);
    for (const p of result.parts) {
      const { x, y, width, height } = p.bbox;
      console.log(`${p.id} ${p.label} ${p.confidence} ${x},${y},${width},${height}`);
    }
    return 0;
  } catch (e) {
    console.error(`parts: ${(e as Error).message}`);
    return 1;
  }
}
