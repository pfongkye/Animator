import { describe, expect, it } from 'vitest';
import { DEFAULT_LINE, DEFAULT_VOICE, MAX_LINE_CHARS, UsageError, cleanLine, parseArgs, workName } from '../src/args.js';

describe('parseArgs', () => {
  it('uses defaults: out and report next to the sheet name, default voice', () => {
    const o = parseArgs(['sheets/fox.png']);
    expect(o).toMatchObject({ sheet: 'sheets/fox.png', out: 'fox.mp4', report: 'fox.report.md', voice: DEFAULT_VOICE });
    expect(o.line).toBeUndefined();
  });
  it('reads every option, with a space or with =', () => {
    const o = parseArgs(['a.jpg', '--line', 'Hi there', '--out=x/y.mp4', '--voice', 'af_bella', '--mouth-sheet', 'm.png', '--approved', 'ap.json', '--landmarks', 'l.json', '--lab', 'lab2']);
    expect(o).toMatchObject({ line: 'Hi there', out: 'x/y.mp4', report: 'x/y.report.md', voice: 'af_bella', mouthSheet: 'm.png', approved: 'ap.json', landmarks: 'l.json', lab: 'lab2' });
  });
  it('takes a value that starts with dashes as the value of the option', () => {
    expect(parseArgs(['a.png', '--line', '--help me']).line).toBe('--help me');
  });
  it('takes a parts folder instead of a sheet, with out named after the folder', () => {
    const o = parseArgs(['--parts', 'work/fox-out/']);
    expect(o).toMatchObject({ parts: 'work/fox-out/', out: 'fox-out.mp4', report: 'fox-out.report.md' });
    expect(o.sheet).toBeUndefined();
  });
  it('reads --redraw and --offline, both off by default', () => {
    expect(parseArgs(['a.png'])).toMatchObject({ redraw: false, offline: false });
    expect(parseArgs(['a.png', '--redraw', '--offline'])).toMatchObject({ redraw: true, offline: true });
  });
  it.each([
    [['--parts', 'dir', '--redraw'], '--redraw needs a sheet'],
    [['a.png', '--offline'], '--offline goes with --redraw'],
    [['a.png', '--redraw', '--redraw'], 'given twice'],
    [['a.png', '--parts', 'dir'], 'a sheet or --parts, not both'],
    [['--parts', 'dir', '--mouth-sheet', 'm.png'], '--mouth-sheet needs a sheet'],
    [[], 'exactly one sheet'],
    [['a.png', 'b.png'], 'exactly one sheet'],
    [['a.png', '--nope', 'x'], 'unknown option --nope'],
    [['a.png', '--line'], 'needs a value'],
    [['a.png', '--line', 'x', '--line-file', 'f'], 'not both'],
    [['a.png', '--out', 'x.avi'], 'must end in .mp4'],
    [['a.png', '--voice', 'af_heart; rm -rf /'], 'not a Kokoro voice'],
    [['a.png', '--out', 'a.mp4', '--out', 'b.mp4'], 'given twice'],
  ])('rejects %j', (argv, msg) => {
    expect(() => parseArgs(argv as string[])).toThrow(UsageError);
    expect(() => parseArgs(argv as string[])).toThrow(msg as string);
  });
});

describe('cleanLine', () => {
  it('returns the default for empty or missing text', () => {
    expect(cleanLine(undefined)).toEqual({ text: DEFAULT_LINE, isDefault: true });
    expect(cleanLine('  \n\t ')).toEqual({ text: DEFAULT_LINE, isDefault: true });
  });
  it('collapses white space and turns control characters into spaces', () => {
    expect(cleanLine('  Hello,\n\n I\u0007m   the fox \r\n')).toEqual({ text: 'Hello, I m the fox', isDefault: false });
  });
  it('keeps quotes and shell characters as plain text', () => {
    expect(cleanLine('say "hi"; $(ls) `x`').text).toBe('say "hi"; $(ls) `x`');
  });
  it('accepts exactly the limit and rejects one more', () => {
    expect(cleanLine('a'.repeat(MAX_LINE_CHARS)).text).toHaveLength(MAX_LINE_CHARS);
    expect(() => cleanLine('a'.repeat(MAX_LINE_CHARS + 1))).toThrow(UsageError);
  });
});

describe('workName', () => {
  it('makes a folder-safe name', () => {
    expect(workName('inputs/My Fox (1).PNG')).toBe('my-fox-1-');
    expect(workName('../../..png')).toBe('sheet');
    expect(workName('../../x..y.png')).toBe('x..y');
    expect(workName('.png')).toBe('png');
    expect(workName('...')).toBe('sheet');
  });
});
