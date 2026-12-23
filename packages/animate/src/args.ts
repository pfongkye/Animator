import path from 'node:path';

/** Line spoken when the caller gives none. Chosen. */
export const DEFAULT_LINE = "Hello, I'm the fox.";
/** Voice used when the caller gives none. Chosen: the voice of the lab clips. */
export const DEFAULT_VOICE = 'af_heart';
/** Longest line, in characters. Chosen: about 20 s of speech. */
export const MAX_LINE_CHARS = 300;

export interface Options {
  /** Sheet image. Absent when --parts is given. */
  sheet?: string;
  /** Parts folder approved in the fix UI, used instead of a sheet. */
  parts?: string;
  /** Text given with --line. */
  line?: string;
  /** File given with --line-file. */
  lineFile?: string;
  out: string;
  /** Markdown report path. The JSON report sits next to it with the extension .json. */
  report: string;
  voice: string;
  landmarks?: string;
  mouthSheet?: string;
  approved?: string;
  lab?: string;
  /** Redraw the parts that still fail after the pixel fixes (specs/M1-redraw.md). Spends image API calls. */
  redraw: boolean;
  /** With redraw: use the recorded drawings, no network call. */
  offline: boolean;
}

export class UsageError extends Error {}

export const USAGE = `usage: animate (<sheet.png|jpg> | --parts <approved parts folder>) [--line <text> | --line-file <file>] [--out <video.mp4>] [--report <report.md>]
               [--voice <name>] [--landmarks <landmarks.json>] [--mouth-sheet <image>] [--approved <approved.json>] [--lab <dir>]
               [--redraw [--offline]]
exit codes: 0 video written (known problems are in the report), 1 unexpected error, 2 usage error, 3 stopped before a video (report written)`;

const VALUE_FLAGS = ['--parts', '--line', '--line-file', '--out', '--report', '--voice', '--landmarks', '--mouth-sheet', '--approved', '--lab'] as const;

/** Parses argv (without node and script). Throws UsageError. Does not touch the file system. */
export function parseArgs(argv: string[]): Options {
  const values = new Map<string, string>();
  const switches = new Set<string>();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--redraw' || a === '--offline') {
      if (switches.has(a)) throw new UsageError(`${a} given twice`);
      switches.add(a);
    } else if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq === -1 ? a : a.slice(0, eq);
      if (!(VALUE_FLAGS as readonly string[]).includes(name)) throw new UsageError(`unknown option ${name}`);
      let value: string | undefined;
      if (eq !== -1) value = a.slice(eq + 1);
      else value = argv[++i];
      if (value === undefined) throw new UsageError(`${name} needs a value`);
      if (values.has(name)) throw new UsageError(`${name} given twice`);
      values.set(name, value);
    } else positional.push(a);
  }
  const parts = values.get('--parts');
  if (parts !== undefined && positional.length) throw new UsageError('give a sheet or --parts, not both');
  if (parts === undefined && positional.length !== 1) throw new UsageError('give exactly one sheet, or --parts <folder>');
  if (parts !== undefined && values.has('--mouth-sheet')) throw new UsageError('--mouth-sheet needs a sheet: with --parts, fix the mouth in the fix UI');
  if (parts !== undefined && switches.has('--redraw')) throw new UsageError('--redraw needs a sheet: an approved parts folder is not changed');
  if (switches.has('--offline') && !switches.has('--redraw')) throw new UsageError('--offline goes with --redraw');
  if (values.has('--line') && values.has('--line-file')) throw new UsageError('give --line or --line-file, not both');
  const sheet = positional[0] as string | undefined;
  const stem = parts !== undefined ? path.basename(path.resolve(parts)) : path.basename(sheet!, path.extname(sheet!));
  const out = values.get('--out') ?? `${stem}.mp4`;
  if (!out.toLowerCase().endsWith('.mp4')) throw new UsageError('--out must end in .mp4');
  const voice = values.get('--voice') ?? DEFAULT_VOICE;
  if (!/^[a-z]{2}_[a-z]+$/.test(voice)) throw new UsageError(`--voice ${voice} is not a Kokoro voice name (for example af_heart)`);
  return {
    sheet,
    parts,
    redraw: switches.has('--redraw'),
    offline: switches.has('--offline'),
    line: values.get('--line'),
    lineFile: values.get('--line-file'),
    out,
    report: values.get('--report') ?? out.replace(/\.mp4$/i, '.report.md'),
    voice,
    landmarks: values.get('--landmarks'),
    mouthSheet: values.get('--mouth-sheet'),
    approved: values.get('--approved'),
    lab: values.get('--lab'),
  };
}

/**
 * Cleans the spoken line: control characters become spaces, runs of white space collapse, the ends are trimmed.
 * An empty result gives DEFAULT_LINE. A line over MAX_LINE_CHARS throws UsageError.
 */
export function cleanLine(raw: string | undefined): { text: string; isDefault: boolean } {
  // eslint-disable-next-line no-control-regex
  const text = (raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return { text: DEFAULT_LINE, isDefault: true };
  if ([...text].length > MAX_LINE_CHARS) throw new UsageError(`the line has ${[...text].length} characters, the limit is ${MAX_LINE_CHARS}`);
  return { text, isDefault: false };
}

/** Folder-safe name for the work folder: lower case letters, digits, dot, dash and underscore. */
export function workName(sheet: string): string {
  const stem = path.basename(sheet, path.extname(sheet)).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[.-]+/, '').slice(0, 60);
  return stem || 'sheet';
}
