// The steps that run after each save (spec M1b, "After each save"): parts check, parts fix, parts place, Iki compose, parts check-composed.
// Steps that would overwrite the user's files run on a copy or are skipped. Every step reports run, skipped (with the reason) or failed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fixDir } from '../../parts/src/fix.js';
import { placeDir } from '../../parts/src/place.js';
import { checkChinVDir, checkComposedDir } from '../../parts/src/composed.js';
import { checkFolder, checksText, listPartIds } from './folder.js';
import { ikiInstalled, iki } from './iki.js';
import { composeLayout, landmarksPath, layoutPath } from './layout.js';

export const STEP_NAMES = ['check', 'fix', 'place', 'compose', 'check-composed'] as const;
export type StepName = (typeof STEP_NAMES)[number];

export interface StepResult { name: StepName; status: 'run' | 'skipped' | 'failed'; reason?: string; note?: string }
export interface ComposedFailure { rule: string; passed: boolean; measured: number; limit: number; message: string }
export interface PipelineResult {
  steps: StepResult[];
  iki: { installed: boolean };
  /** lip-ticks and chin-v of the composed layers. Empty when check-composed did not run. */
  composed: ComposedFailure[];
  /** True when layers/preview.png exists after the run. */
  preview: boolean;
  seconds: number;
}

export interface PipelineOptions {
  /** The lab folder: cwd of Iki, holds node_modules/@ikijs/mcp and lib/iki-tool.mjs. */
  ikiRoot: string;
}

/**
 * Work folder (chosen): `<ikiRoot>/.fix-ui/<random>/` when Iki is installed, because Iki refuses paths outside its cwd,
 * else the system temp folder. It holds `parts/` (a copy of the parts) and `layers/` (the compose output).
 * The parts folder of the user gets no extra files. The work folder is deleted when the server closes.
 */
export function createPipeline(opts: PipelineOptions) {
  let work: string | undefined;
  let last: PipelineResult | undefined;
  let running: Promise<PipelineResult> | undefined;
  let queued: Promise<PipelineResult> | undefined;

  const workDir = (): string => {
    if (work) return work;
    if (ikiInstalled(opts.ikiRoot)) {
      const base = path.join(opts.ikiRoot, '.fix-ui');
      fs.mkdirSync(base, { recursive: true });
      work = fs.mkdtempSync(path.join(base, 'run-'));
    } else work = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-ui-work-'));
    return work;
  };

  async function execute(dir: string): Promise<PipelineResult> {
    const t0 = Date.now();
    const installed = ikiInstalled(opts.ikiRoot);
    const steps: StepResult[] = [];
    const composed: ComposedFailure[] = [];
    let broken: string | undefined;
    let layers: string | undefined;

    /** Runs one step. `fn` returns a skip reason or a note. An error marks the step failed and skips the later steps. */
    const step = async (name: StepName, fn: () => Promise<{ skip: string } | { skip?: undefined; note?: string }>): Promise<boolean> => {
      if (broken) { steps.push({ name, status: 'skipped', reason: `${broken}` }); return false; }
      try {
        const r = await fn();
        if (r.skip !== undefined) { steps.push({ name, status: 'skipped', reason: r.skip }); return false; }
        steps.push({ name, status: 'run', ...(r.note ? { note: r.note } : {}) });
        return true;
      } catch (e) {
        steps.push({ name, status: 'failed', reason: (e as Error).message });
        broken = `an earlier step failed (${name})`;
        return false;
      }
    };

    const w = workDir();
    const stage = path.join(w, 'parts');
    const layersDir = path.join(w, 'layers');

    await step('check', async () => {
      const { checks } = await checkFolder(dir);
      fs.writeFileSync(path.join(dir, 'checks.json'), checksText(checks));
      return { note: `${checks.length} parts, ${checks.filter((c) => !c.passed).length} fail` };
    });
    if (!broken) {
      // The copy every later step reads. The user's files stay as they are.
      fs.rmSync(stage, { recursive: true, force: true });
      fs.mkdirSync(stage, { recursive: true });
      for (const id of listPartIds(dir)) fs.copyFileSync(path.join(dir, `${id}.png`), path.join(stage, `${id}.png`));
      if (fs.existsSync(path.join(dir, 'parts.json'))) fs.copyFileSync(path.join(dir, 'parts.json'), path.join(stage, 'parts.json'));
    }
    await step('fix', async () => {
      if (!fs.existsSync(path.join(stage, 'parts.json'))) return { skip: 'no parts.json in the folder (it is not the output of parts detect), and parts fix needs it' };
      const { fixes, despilled } = await fixDir(stage);
      return { note: `on a copy, your part files are not changed: ${fixes.length} fixes, despill on ${Object.keys(despilled).length} parts` };
    });
    await step('place', async () => {
      const existing = layoutPath(dir);
      if (existing) return { skip: `${path.basename(existing)} exists, kept as you saved it` };
      const landmarks = landmarksPath(dir);
      if (!landmarks) return { skip: 'no layout.json and no landmarks.json' };
      const { warnings } = await placeDir(stage, landmarks, path.join(dir, 'layout.json'), { hairBack: fs.existsSync(path.join(stage, 'hair_back.png')) });
      return { note: `wrote layout.json (${warnings.length} warnings)` };
    });
    const composedOk = await step('compose', async () => {
      const file = layoutPath(dir);
      if (!file) return { skip: 'no layout.json' };
      if (!installed) return { skip: 'Iki not installed' };
      fs.rmSync(layersDir, { recursive: true, force: true });
      fs.mkdirSync(layersDir, { recursive: true });
      const rel = (p: string) => path.relative(opts.ikiRoot, p);
      await iki(opts.ikiRoot, 'compose_layers_from_parts', { partsDir: rel(stage), outDir: rel(layersDir), layout: composeLayout(file) });
      layers = layersDir;
      return { note: `${fs.readdirSync(layersDir).filter((f) => f.endsWith('.png')).length} files` };
    });
    await step('check-composed', async () => {
      if (!composedOk || !layers) return { skip: installed ? 'no composed layers' : 'Iki not installed' };
      const lip = await checkComposedDir(layers);
      const chin = await checkChinVDir(layers);
      for (const c of [lip, chin]) if (c) composed.push({ rule: c.rule, passed: c.passed, measured: c.measured, limit: c.limit, message: c.message });
      return {};
    });
    if (!layers) fs.rmSync(layersDir, { recursive: true, force: true }); // no stale preview after a failed run
    const result: PipelineResult = { steps, iki: { installed }, composed, preview: fs.existsSync(path.join(layersDir, 'preview.png')), seconds: Math.round((Date.now() - t0) / 100) / 10 };
    last = result;
    return result;
  }

  return {
    /**
     * Runs the steps. Runs never overlap (they share the work folder). A call that arrives while a run is going waits for it, then runs.
     * Calls that arrive while one run is already waiting share that waiting run, which reads the files when it starts.
     */
    run(dir: string): Promise<PipelineResult> {
      if (queued) return queued;
      const start = (): Promise<PipelineResult> => { queued = undefined; const p = execute(dir).finally(() => { if (running === p) running = undefined; }); running = p; return p; };
      if (!running) return start();
      queued = running.catch(() => undefined).then(start);
      return queued;
    },
    last: () => last,
    /** Path of the composed preview, or undefined before the first composed run. */
    previewFile(): string | undefined {
      const f = work && path.join(work, 'layers', 'preview.png');
      return f && fs.existsSync(f) ? f : undefined;
    },
    dispose(): void { if (work) fs.rmSync(work, { recursive: true, force: true }); work = undefined; },
  };
}
