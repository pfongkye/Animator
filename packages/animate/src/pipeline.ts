import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  detectPartsWithCrops, writeResult, fixDir, checkDir, placeDir, computeLayout, readPartSizes, neckTop, CANVAS, type Landmarks, fixChinDir, fixTeethDir, fixLowerLipDir, fixTuftDir, checkComposedDir, checkChinVDir,
} from '../../parts/src/index.js';
import { UsageError, cleanLine, workName, type Options } from './args.js';
import { NECK_STUB_MAX, cutBodyFile, trimNeckStubFile } from './body.js';
import { MAX_CLIP_SECONDS, clipSeconds, invalidLine, parseDuration, rigLayers } from './helpers.js';
import { applyWaivers, checkProblems, noteRole, parseApproved, parseLayerNotes, renderMarkdown, type Problem, type Report, type StepRecord } from './report.js';
import { run } from './run.js';
import { REQUIRED_LABELS, readApprovedPartsDir, type ApprovedParts } from './parts-dir.js';
import { redrawDir } from '../../parts/src/redraw/dir.js';
import { GeminiRedraw } from '../../parts/src/redraw/gemini.js';
import { StubRedraw } from '../../parts/src/redraw/redraw.js';

const HERE = path.dirname(new URL(import.meta.url).pathname);
export const REPO_ROOT = path.resolve(HERE, '../../..');
export { REQUIRED_LABELS };
/** Layout of an empty hair_front when the sheet has none. Same numbers as the fox (lab/chars/fox-parts-v3/layout.json). Chosen. */
const HAIR_FRONT_PLACEHOLDER = { src: 'hair_front.png', cx: 550, cy: 329, w: 127 };

class Stop extends Error {
  constructor(public at: string, message: string) { super(message); }
}

type Log = (line: string) => void;

export async function animate(opts: Options, log: Log = (l) => console.log(l)): Promise<number> {
  // ---- Inputs. A bad input is a usage error: no work folder and no report.
  const lab = path.resolve(opts.lab ?? path.join(REPO_ROOT, 'lab'));
  const source = opts.parts ?? opts.sheet;
  if (source === undefined) throw new UsageError('give a sheet or --parts');
  const sheet = path.resolve(source);
  let approvedParts: ApprovedParts | undefined;
  if (opts.parts !== undefined) approvedParts = readApprovedPartsDir(sheet, opts.approved && path.resolve(opts.approved));
  else if (!/\.(png|jpe?g|webp)$/i.test(sheet) || !fs.existsSync(sheet)) throw new UsageError(`sheet not found or not a png, jpg or webp: ${source}`);
  if (opts.mouthSheet && !fs.existsSync(opts.mouthSheet)) throw new UsageError(`mouth sheet not found: ${opts.mouthSheet}`);
  let lineRaw = opts.line;
  if (opts.lineFile !== undefined) {
    if (!fs.existsSync(opts.lineFile) || fs.statSync(opts.lineFile).size > 65536) throw new UsageError(`line file missing or over 64 KB: ${opts.lineFile}`);
    lineRaw = fs.readFileSync(opts.lineFile, 'utf8');
  }
  const { text: line, isDefault: lineIsDefault } = cleanLine(lineRaw);
  const defaultLandmarks = path.join(lab, 'chars/fox/landmarks.json');
  const landmarks = path.resolve(opts.landmarks ?? defaultLandmarks);
  if (!fs.existsSync(landmarks)) throw new UsageError(`landmarks file not found: ${landmarks}`);
  let waivers: ReturnType<typeof parseApproved> = [];
  if (approvedParts) waivers = approvedParts.waivers;
  else if (opts.approved) {
    try { waivers = parseApproved(JSON.parse(fs.readFileSync(opts.approved, 'utf8'))); } catch (e) { throw new UsageError(`cannot read ${opts.approved}: ${(e as Error).message}`); }
  }
  if (opts.redraw && !opts.offline && !process.env.GEMINI_API_KEY) throw new UsageError('--redraw needs GEMINI_API_KEY, or --offline for the recorded drawings');
  const missing = prerequisites(lab);
  if (missing.length) throw new UsageError(`missing in ${lab}: ${missing.join(', ')}. Run lab/setup.sh --pipeline`);

  const outFile = path.resolve(opts.out);
  const work = path.join(lab, '.animate', workName(source));
  const rel = (p: string) => path.relative(lab, p);
  fs.rmSync(work, { recursive: true, force: true });
  const dirs = { parts: path.join(work, 'parts'), layers: path.join(work, 'layers'), site: path.join(work, 'site'), mouth: path.join(work, 'mouth-sheet') };
  for (const d of [dirs.layers, dirs.site]) fs.mkdirSync(d, { recursive: true });

  const report: Report = {
    status: 'stopped', sheet: source, line, lineIsDefault, voice: opts.voice,
    landmarks: opts.landmarks ?? 'lab/chars/fox/landmarks.json', landmarksIsDefault: !opts.landmarks,
    mouthSheet: opts.mouthSheet, approved: opts.approved, steps: [], problems: [],
  };
  const problems: Problem[] = report.problems;
  let n = 0;
  const step = async <T>(name: string, fn: () => Promise<{ note?: string; problems?: number; value?: T }>): Promise<T | undefined> => {
    const t0 = Date.now();
    const before = problems.length;
    n++;
    try {
      const r = await fn();
      const rec: StepRecord = { name, status: problems.length > before ? 'problem' : 'ok', seconds: (Date.now() - t0) / 1000, note: r.note };
      report.steps.push(rec);
      log(`[${n}] ${name}: ${rec.status}${r.note ? ` (${r.note})` : ''} ${rec.seconds.toFixed(1)} s`);
      return r.value;
    } catch (e) {
      const stop = e instanceof Stop ? e : new Stop(name, (e as Error).message);
      report.steps.push({ name, status: 'failed', seconds: (Date.now() - t0) / 1000, note: stop.message });
      log(`[${n}] ${name}: failed (${stop.message})`);
      throw stop;
    }
  };
  const iki = async (tool: string, args: unknown, at: string) => {
    const r = await run('node', ['lib/iki-tool.mjs', tool, JSON.stringify(args)], { cwd: lab });
    const bad = invalidLine(r.stdout) ?? (r.code !== 0 ? `${tool} exited ${r.code}: ${(r.stderr || r.stdout).trim().slice(0, 300)}` : undefined);
    if (bad) throw new Stop(at, bad);
    return r.stdout;
  };

  let emptyHairFront = false;
  let notesOfCompose = '';
  try {
    if (approvedParts) {
      const ap = approvedParts;
      await step('read approved parts', async () => {
        fs.mkdirSync(dirs.parts, { recursive: true });
        for (const f of ap.files) fs.copyFileSync(path.join(sheet, f), path.join(dirs.parts, f));
        // checkDir needs parts.json. The fix UI's own one keeps labels; without it the file name is the label.
        const own = path.join(sheet, 'parts.json');
        const ids = ap.files.map((f) => f.replace(/\.png$/, ''));
        const listed = fs.existsSync(own) ? (JSON.parse(fs.readFileSync(own, 'utf8')) as { id: string }[]).filter((p) => ids.includes(p.id)) : [];
        const entries = listed.length === ids.length ? listed : ids.map((id) => ({ id, label: id, confidence: 1, bbox: { x: 0, y: 0, width: 0, height: 0 } }));
        fs.writeFileSync(path.join(dirs.parts, 'parts.json'), JSON.stringify(entries, null, 2) + '\n');
        problems.push(...checkProblems(await checkDir(dirs.parts)));
        if (ap.layoutEdited) problems.push({ source: 'placement', part: 'layout', message: 'layout.json from the fix UI is not used yet: parts are placed from the landmarks' });
        return { note: `${ap.files.length} parts, approved ${ap.approvedAt}` };
      });
    } else {
      await step('detect parts', async () => {
        const meta = await sharp(sheet).metadata();
        const result = await detectPartsWithCrops(sheet, { trimMouthFlicks: true, cleanMouthInterior: true });
        await writeResult(dirs.parts, result);
        const found = new Set(result.parts.map((p) => p.label));
        const absent = REQUIRED_LABELS.filter((l) => !found.has(l));
        if (absent.length) throw new Stop('detect parts', `the sheet has no ${absent.join(', ')} (found: ${[...found].join(', ') || 'nothing'}, ${meta.width}x${meta.height} px)`);
        return { note: `${result.parts.length} parts, sheet ${meta.width}x${meta.height}` };
      });
      const meta = await sharp(sheet).metadata();
      const scale = Math.sqrt((meta.width ?? 1024) * (meta.height ?? 1024)) / 1024;

      if (opts.mouthSheet) {
        await step('take mouth from mouth sheet', async () => {
          const r = await detectPartsWithCrops(path.resolve(opts.mouthSheet!), { trimMouthFlicks: true, cleanMouthInterior: true });
          await writeResult(dirs.mouth, r);
          if (!r.parts.some((p) => p.label === 'mouth_keyed')) throw new Stop('take mouth from mouth sheet', 'the mouth sheet has no mouth_keyed part');
          const m = await sharp(path.resolve(opts.mouthSheet!)).metadata();
          await fixDir(dirs.mouth, undefined, Math.sqrt((m.width ?? 1024) * (m.height ?? 1024)) / 1024);
          fs.copyFileSync(path.join(dirs.mouth, 'mouth_keyed.png'), path.join(dirs.parts, 'mouth_keyed.png'));
          return { note: opts.mouthSheet };
        });
      }

      await step('check and fix parts', async () => {
        const { checks, fixes } = await fixDir(dirs.parts, undefined, scale);
        problems.push(...checkProblems(checks));
        return { note: `${fixes.length} fixes applied, ${checks.filter((c) => !c.passed).length} parts still fail` };
      });

      if (opts.redraw) {
        await step('redraw parts', async () => {
          const r = await redrawDir(dirs.parts, { redraw: opts.offline ? new StubRedraw() : new GeminiRedraw(), reference: sheet });
          // The part problems listed before the redraw are replaced by the checks of the redrawn parts.
          const fresh = checkProblems(JSON.parse(fs.readFileSync(path.join(dirs.parts, 'checks.json'), 'utf8')));
          for (let i = problems.length - 1; i >= 0; i--) if (problems[i].source === 'part-check') problems.splice(i, 1);
          problems.push(...fresh);
          for (const id of r.notTried) problems.push({ source: 'part-check', part: id, message: `${id} not redrawn: the run reached its call limit` });
          const kept = r.entries.filter((e) => e.result === 'kept').map((e) => e.id);
          return { note: `${r.calls} call${r.calls === 1 ? '' : 's'} to ${opts.offline ? 'StubRedraw' : 'GeminiRedraw'}, kept ${kept.join(', ') || 'none'}` };
        });
      }
    }

    const layoutFile = path.join(work, 'layout.json');
    await step('limit body height', async () => {
      // The body width and the neck line depend on the face, so place once to read them.
      const bodyFile = path.join(dirs.parts, 'body.png');
      const lm = JSON.parse(fs.readFileSync(landmarks, 'utf8')) as Landmarks;
      const place = async () => { const sizes = await readPartSizes(dirs.parts); return { sizes, layout: computeLayout(sizes, lm, { hairBack: true }).layout }; };
      let { sizes, layout } = await place();
      if (!layout.body) return { note: 'body kept, no body placement' };
      const notes: string[] = [];
      const stub = await trimNeckStubFile(bodyFile, layout.body.w);
      if (stub) {
        problems.push({ source: 'placement', part: 'body', message: `body neck stub cut from the top, ${stub.from.join('x')} to ${stub.to.join('x')} px: it was longer than ${NECK_STUB_MAX} px` });
        notes.push(`neck stub ${stub.from.join('x')} to ${stub.to.join('x')}`);
        ({ sizes, layout } = await place());
      }
      const top = neckTop(layout, sizes, lm);
      if (top === undefined) return { note: notes.join(', ') || 'body kept, no neck line' };
      const cut = await cutBodyFile(bodyFile, layout.body!.w, CANVAS.height - top);
      if (cut) {
        problems.push({ source: 'placement', part: 'body', message: `body cut from ${cut.from.join('x')} to ${cut.to.join('x')} px: it spans the neck line (y ${Math.round(top)}) to the canvas bottom` });
        notes.push(`${cut.from.join('x')} to ${cut.to.join('x')}`);
      }
      return { note: notes.join(', ') || 'body kept' };
    });
    await step('place parts', async () => {
      const { layout, warnings } = await placeDir(dirs.parts, landmarks, layoutFile, { hairBack: true });
      for (const w of warnings) problems.push({ source: 'placement', part: w.role, message: w.message });
      if (!layout.face) throw new Stop('place parts', 'placement produced no face entry');
      if (!layout.hair_front) {
        // Iki compose needs a hair_front file. An empty one (two alpha-1 pixels) draws nothing.
        emptyHairFront = true;
        const w = 64, h = 32, buf = Buffer.alloc(w * h * 4);
        for (const [x, y] of [[0, 0], [w - 1, h - 1]]) buf[(y * w + x) * 4 + 3] = 1;
        await sharp(buf, { raw: { width: w, height: h, channels: 4 } }).png().toFile(path.join(dirs.parts, 'hair_front.png'));
        layout.hair_front = { ...HAIR_FRONT_PLACEHOLDER };
        fs.writeFileSync(layoutFile, JSON.stringify({ layout, warnings }, null, 1) + '\n');
      }
      return { note: `${Object.keys(layout).length} roles${emptyHairFront ? ', empty hair_front added' : ''}` };
    });

    await step('fix chin, teeth, tuft', async () => {
      const notes: string[] = [];
      const attempt = async (what: string, fn: () => Promise<number>) => {
        try { notes.push(`${what} ${await fn()} px`); } catch (e) { problems.push({ source: 'part-check', part: what, message: `${what} fix failed: ${(e as Error).message}` }); }
      };
      await attempt('chin', () => fixChinDir(dirs.parts, layoutFile));
      await attempt('teeth', () => fixTeethDir(dirs.parts));
      await attempt('lower lip', () => fixLowerLipDir(dirs.parts));
      if (emptyHairFront) notes.push('tuft skipped, no hair_front');
      else await attempt('tuft', () => fixTuftDir(dirs.parts, layoutFile));
      return { note: notes.join(', ') };
    });

    await step('compose layers', async () => {
      const { layout } = JSON.parse(fs.readFileSync(layoutFile, 'utf8'));
      const text = await iki('compose_layers_from_parts', { partsDir: rel(dirs.parts), outDir: rel(dirs.layers), layout }, 'compose layers');
      notesOfCompose = text;
      return { note: `${fs.readdirSync(dirs.layers).filter((f) => f.endsWith('.png')).length} files` };
    });

    await step('measure layers and composed checks', async () => {
      const measured = await iki('measure_layers', { layersDir: rel(dirs.layers) }, 'measure layers');
      for (const note of parseLayerNotes(notesOfCompose, measured)) {
        const role = noteRole(note);
        if (emptyHairFront && role === 'hair_front') continue;
        problems.push({ source: 'layers', part: role, message: note });
      }
      for (const c of [await checkComposedDir(dirs.layers).catch((e) => ({ passed: false, message: `lip-ticks check failed: ${(e as Error).message}`, rule: 'lip-ticks' as const })), await checkChinVDir(dirs.layers)]) {
        if (c && !c.passed) problems.push({ source: 'composed', part: c.rule, rule: c.rule, message: c.message });
      }
      return {};
    });

    const model = path.join(work, 'out', 'model.iki');
    fs.mkdirSync(path.dirname(model), { recursive: true });
    await step('rig and validate', async () => {
      const layers = rigLayers(fs.readdirSync(dirs.layers), { emptyHairFront }).map((f) => ({ path: rel(path.join(dirs.layers, f)) }));
      await iki('auto_rig_from_layers', { layers, outputPath: rel(model), quantizeColors: 256 }, 'rig and validate');
      const v = await run('node', ['lib/validate-iki.mjs', rel(model)], { cwd: lab });
      if (v.code !== 0) throw new Stop('rig and validate', `validate_iki: ${v.stdout.trim().slice(0, 300)}`);
      return { note: `${layers.length} layers` };
    });

    const wav = path.join(work, 'line.wav');
    const audioSeconds = (await step('speak the line', async () => {
      const r = await run(path.join(lab, '.venv/bin/python'), ['spikes/audio/tts-line.py', rel(wav), opts.voice], { cwd: lab, input: line });
      const secs = Number(r.stdout.trim().split('\n').pop());
      if (r.code !== 0 || !(secs > 0)) throw new Stop('speak the line', (r.stderr || r.stdout).trim().split('\n').pop() || 'no audio');
      if (clipSeconds(secs) > MAX_CLIP_SECONDS) throw new Stop('speak the line', `the clip would be ${clipSeconds(secs)} s, the limit is ${MAX_CLIP_SECONDS} s`);
      return { note: `${secs.toFixed(2)} s of speech`, value: secs };
    }))!;

    await step('mouth cues', async () => {
      const rhubarb = findRhubarb(lab);
      const r = await run(rhubarb, ['-f', 'json', '--extendedShapes', 'GHX', '-o', path.join(dirs.site, 'cues.json'), wav], { cwd: lab });
      if (r.code !== 0 || !fs.existsSync(path.join(dirs.site, 'cues.json'))) throw new Stop('mouth cues', `rhubarb exited ${r.code}: ${r.stderr.trim().slice(-300)}`);
      return {};
    });

    const seconds = clipSeconds(audioSeconds);
    await step('render video', async () => {
      const b = await run(path.join(lab, 'node_modules/.bin/esbuild'), ['spikes/iki/page.ts', '--bundle', '--format=esm', '--target=es2022', `--outfile=${path.join(dirs.site, 'page.js')}`, '--log-level=error'], { cwd: lab });
      if (b.code !== 0) throw new Stop('render video', `esbuild: ${b.stderr.trim().slice(0, 300)}`);
      fs.copyFileSync(path.join(lab, 'spikes/iki/index.html'), path.join(dirs.site, 'index.html'));
      fs.copyFileSync(model, path.join(dirs.site, 'model.iki'));
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      fs.rmSync(outFile, { force: true });
      const r = await run('node', ['spikes/iki/render-animate.mjs', rel(dirs.site), rel(wav), outFile, String(seconds)], { cwd: lab, timeoutMs: 1_500_000 });
      if (r.code !== 0 || !fs.existsSync(outFile)) throw new Stop('render video', `renderer exited ${r.code}: ${(r.stderr || r.stdout).trim().slice(-300)}`);
      const probe = await run(path.join(lab, 'bin/ffmpeg'), ['-hide_banner', '-i', outFile], { cwd: lab });
      const got = parseDuration(probe.stderr) ?? 0;
      report.video = { path: opts.out, seconds: got, bytes: fs.statSync(outFile).size };
      report.status = 'video';
      return { note: `${got.toFixed(1)} s, ${report.video.bytes} bytes` };
    });
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    report.stoppedAt = e.at;
    report.stopReason = e.message;
  }
  report.problems = applyWaivers(report.problems, waivers);
  writeReport(path.resolve(opts.report), report);
  log(report.status === 'video' ? `video: ${opts.out}` : `stopped at ${report.stoppedAt}: ${report.stopReason}`);
  log(`report: ${opts.report}`);
  return report.status === 'video' ? 0 : 3;
}

function writeReport(mdPath: string, report: Report): void {
  fs.mkdirSync(path.dirname(mdPath), { recursive: true });
  fs.writeFileSync(mdPath, renderMarkdown(report));
  fs.writeFileSync(mdPath.replace(/\.md$/i, '') + '.json', JSON.stringify(report, null, 2) + '\n');
}

function findRhubarb(lab: string): string {
  const base = path.join(lab, 'tools/rhubarb-bin');
  for (const d of fs.readdirSync(base)) {
    const f = path.join(base, d, 'rhubarb');
    if (fs.existsSync(f)) return f;
  }
  throw new Stop('mouth cues', 'rhubarb not found in lab/tools/rhubarb-bin');
}

/** Names of the lab files the pipeline needs and cannot find. */
export function prerequisites(lab: string): string[] {
  const need = ['node_modules/@ikijs/mcp/package.json', 'node_modules/.bin/esbuild', '.venv/bin/python', 'bin/ffmpeg', 'models/kokoro-v1.0.onnx', 'models/voices-v1.0.bin', 'lib/iki-tool.mjs'];
  const out = need.filter((f) => !fs.existsSync(path.join(lab, f)));
  const rb = path.join(lab, 'tools/rhubarb-bin');
  if (!fs.existsSync(rb) || !fs.readdirSync(rb).some((d) => fs.existsSync(path.join(rb, d, 'rhubarb')))) out.push('tools/rhubarb-bin/*/rhubarb');
  return out;
}
