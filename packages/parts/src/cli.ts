import { detectPartsWithCrops } from './detect.js';
import { writeResult } from './crops.js';
import { checkDir } from './check-dir.js';
import { fixDir } from './fix.js';

const USAGE = 'usage: parts detect <sheet> <out-dir> [--trim-mouth-flicks] [--clean-mouth-interior]\n       parts check <parts-dir>\n       parts fix <parts-dir>';

export async function main(argv: string[]): Promise<number> {
  const flags = argv.filter((a) => a.startsWith('--'));
  const [cmd, sheet, outDir] = argv.filter((a) => !a.startsWith('--'));
  if (cmd === 'check') {
    if (!sheet || outDir || flags.length) { console.error(USAGE); return 2; }
    try {
      const checks = await checkDir(sheet);
      for (const c of checks) {
        if (c.passed) console.log(`${c.id} ok`);
        for (const f of c.failures) console.log(f.message);
      }
      return checks.every((c) => c.passed) ? 0 : 1;
    } catch (e) {
      console.error(`parts: ${(e as Error).message}`);
      return 1;
    }
  }
  if (cmd === 'fix') {
    if (!sheet || outDir || flags.length) { console.error(USAGE); return 2; }
    try {
      const { checks, fixes, despilled } = await fixDir(sheet);
      for (const f of fixes) console.log(`${f.id} ${f.fix}: ${f.rule} ${f.before} -> ${f.after}`);
      for (const [id, n] of Object.entries(despilled)) console.log(`${id} despill: ${n} px`);
      for (const c of checks) {
        if (c.passed) console.log(`${c.id} ok`);
        for (const f of c.failures) console.log(f.message);
        if (c.needsRegeneration) console.log(`${c.id} needsRegeneration`);
      }
      return checks.some((c) => c.needsRegeneration) ? 1 : 0;
    } catch (e) {
      console.error(`parts: ${(e as Error).message}`);
      return 1;
    }
  }
  const known = ['--trim-mouth-flicks', '--clean-mouth-interior'];
  if (cmd !== 'detect' || flags.some((f) => !known.includes(f)) || !sheet || !outDir) {
    console.error(USAGE);
    return 2;
  }
  try {
    const result = await detectPartsWithCrops(sheet, {
      trimMouthFlicks: flags.includes('--trim-mouth-flicks'),
      cleanMouthInterior: flags.includes('--clean-mouth-interior'),
    });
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
