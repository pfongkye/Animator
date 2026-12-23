import { detectPartsWithCrops } from './detect.js';
import { writeResult } from './crops.js';
import { checkDir } from './check-dir.js';
import { fixDir } from './fix.js';
import { placeDir } from './place.js';
import { fixChinDir } from './chin-fix.js';
import { fixTeethDir } from './teeth-fix.js';
import { fixLowerLipDir } from './lip-fix.js';
import { fixTuftDir } from './tuft-fix.js';
import fs from 'node:fs';
import { DEFAULT_ATTEMPTS, DEFAULT_MAX_CALLS, redrawDir } from './redraw/dir.js';
import { GeminiRedraw } from './redraw/gemini.js';
import { StubRedraw } from './redraw/redraw.js';
import { checkChinVDir, checkComposedDir } from './composed.js';

const USAGE = 'usage: parts detect <sheet> <out-dir> [--trim-mouth-flicks] [--clean-mouth-interior]\n       parts check <parts-dir>\n       parts fix <parts-dir>\n       parts check-composed <layers-dir>\n       parts fix-chin <parts-dir> <layout.json>\n       parts fix-teeth <parts-dir>\n       parts fix-lower-lip <parts-dir>\n       parts fix-tuft <parts-dir> <layout.json>\n       parts place <parts-dir> <landmarks.json> <out-layout.json> [--full-body] [--hair-back]\n       parts redraw <parts-dir> --reference <image> [--offline] [--max-calls <n>] [--attempts <n>]';

/** `parts redraw <parts-dir> --reference <image> [--offline] [--max-calls <n>] [--attempts <n>]` (specs/M1-redraw.md). */
async function redrawCommand(args: string[]): Promise<number> {
  const values = new Map<string, string>();
  const positional: string[] = [];
  let offline = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--offline') offline = true;
    else if (a === '--reference' || a === '--max-calls' || a === '--attempts') {
      if (args[i + 1] === undefined || values.has(a)) { console.error(USAGE); return 2; }
      values.set(a, args[++i]);
    } else if (a.startsWith('--')) { console.error(USAGE); return 2; }
    else positional.push(a);
  }
  const count = (flag: string, fallback: number): number | undefined => {
    const v = values.get(flag);
    if (v === undefined) return fallback;
    return /^[1-9]\d{0,2}$/.test(v) ? Number(v) : undefined;
  };
  const maxCalls = count('--max-calls', DEFAULT_MAX_CALLS), attempts = count('--attempts', DEFAULT_ATTEMPTS);
  const reference = values.get('--reference');
  if (positional.length !== 1 || !reference || maxCalls === undefined || attempts === undefined) { console.error(USAGE); return 2; }
  if (!fs.existsSync(reference)) { console.error(`parts: reference image not found: ${reference}`); return 2; }
  if (!offline && !process.env.GEMINI_API_KEY) { console.error('parts: GEMINI_API_KEY is not set. Set it, or pass --offline for the recorded drawings.'); return 2; }
  try {
    const r = await redrawDir(positional[0], { redraw: offline ? new StubRedraw() : new GeminiRedraw(), reference, maxCalls, attempts });
    for (const e of r.entries) console.log(`${e.id} attempt ${e.attempt}: ${e.result}${e.message ? ` (${e.message})` : ''}${e.after.length ? ` (${e.after.map((f) => f.rule).join(', ')})` : ''}`);
    console.log(`${r.calls} call${r.calls === 1 ? '' : 's'} to ${offline ? 'StubRedraw' : 'GeminiRedraw'}`);
    if (r.notTried.length) console.log(`not tried: ${r.notTried.join(', ')} (--max-calls ${maxCalls} reached)`);
    if (r.stillFailing.length) console.log(`needsRegeneration: ${r.stillFailing.join(', ')}`);
    return r.notTried.length || r.stillFailing.length ? 1 : 0;
  } catch (e) {
    const key = process.env.GEMINI_API_KEY;
    const msg = (e as Error).message;
    console.error(`parts: ${key ? msg.split(key).join('[key]') : msg}`);
    return 1;
  }
}

export async function main(argv: string[]): Promise<number> {
  if (argv[0] === 'redraw') return redrawCommand(argv.slice(1));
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
