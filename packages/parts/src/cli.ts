import { detectPartsWithCrops } from './detect.js';
import { writeResult } from './crops.js';
import { checkDir } from './check-dir.js';
import { fixDir } from './fix.js';
import { placeDir } from './place.js';
import { fixChinDir } from './chin-fix.js';
import { fixTeethDir } from './teeth-fix.js';
import { fixLowerLipDir } from './lip-fix.js';
import { fixTuftDir } from './tuft-fix.js';
import { checkChinVDir, checkComposedDir } from './composed.js';

const USAGE = 'usage: parts detect <sheet> <out-dir> [--trim-mouth-flicks] [--clean-mouth-interior]\n       parts check <parts-dir>\n       parts fix <parts-dir>\n       parts check-composed <layers-dir>\n       parts fix-chin <parts-dir> <layout.json>\n       parts fix-teeth <parts-dir>\n       parts fix-lower-lip <parts-dir>\n       parts fix-tuft <parts-dir> <layout.json>\n       parts place <parts-dir> <landmarks.json> <out-layout.json> [--full-body] [--hair-back]';

export async function main(argv: string[]): Promise<number> {
  const flags = argv.filter((a) => a.startsWith('--'));
  const [cmd, sheet, outDir, outFile, ...extra] = argv.filter((a) => !a.startsWith('--'));
  if (cmd === 'place') {
    if (!sheet || !outDir || !outFile || extra.length || flags.some((f) => f !== '--full-body' && f !== '--hair-back')) { console.error(USAGE); return 2; }
    try {
      const { warnings } = await placeDir(sheet, outDir, outFile, { fullBody: flags.includes('--full-body'), hairBack: flags.includes('--hair-back') });
      for (const w of warnings) console.log(`${w.role}: ${w.message}`);
      if (!warnings.length) console.log(`wrote ${outFile}`);
      return warnings.length ? 1 : 0;
    } catch (e) {
      console.error(`parts: ${(e as Error).message}`);
      return 1;
    }
  }
  if (cmd === 'fix-chin') {
    if (!sheet || !outDir || outFile || flags.length) { console.error(USAGE); return 2; }
    try {
      console.log(`face chin-v: ${await fixChinDir(sheet, outDir)} px painted cream`);
      return 0;
    } catch (e) {
      console.error(`parts: ${(e as Error).message}`);
      return 1;
    }
  }
  if (cmd === 'fix-teeth') {
    if (!sheet || outDir || outFile || flags.length) { console.error(USAGE); return 2; }
    try {
      console.log(`mouth_interior teeth: ${await fixTeethDir(sheet)} px painted dark`);
      return 0;
    } catch (e) {
      console.error(`parts: ${(e as Error).message}`);
      return 1;
    }
  }
  if (cmd === 'fix-lower-lip') {
    if (!sheet || outDir || outFile || flags.length) { console.error(USAGE); return 2; }
    try {
      console.log(`mouth_keyed lower lip: ${await fixLowerLipDir(sheet)} px joined and painted the muzzle colour`);
      return 0;
    } catch (e) {
      console.error(`parts: ${(e as Error).message}`);
      return 1;
    }
  }
  if (cmd === 'fix-tuft') {
    if (!sheet || !outDir || outFile || flags.length) { console.error(USAGE); return 2; }
    try {
      console.log(`hair_back tuft: ${await fixTuftDir(sheet, outDir)} px filled`);
      return 0;
    } catch (e) {
      console.error(`parts: ${(e as Error).message}`);
      return 1;
    }
  }
  if (cmd === 'check-composed') {
    if (!sheet || outDir || outFile || flags.length) { console.error(USAGE); return 2; }
    try {
      const checks = [await checkComposedDir(sheet), await checkChinVDir(sheet)].filter((c) => c !== undefined);
      for (const c of checks) console.log(c.message);
      return checks.every((c) => c.passed) ? 0 : 1;
    } catch (e) {
      console.error(`parts: ${(e as Error).message}`);
      return 1;
    }
  }
  if (cmd === 'check') {
    if (!sheet || outDir || outFile || flags.length) { console.error(USAGE); return 2; }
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
    if (!sheet || outDir || outFile || flags.length) { console.error(USAGE); return 2; }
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
