import { describe, expect, it } from 'vitest';
import { applyWaivers, checkProblems, noteRole, parseApproved, parseLayerNotes, renderMarkdown, type Report } from '../src/report.js';

describe('approved.json', () => {
  it('reads waived entries; a missing array means none', () => {
    expect(parseApproved({})).toEqual([]);
    expect(parseApproved({ waived: [{ part: 'body', rule: 'edge-touch', reason: 'cut by design', measured: 606 }] })).toEqual([{ part: 'body', rule: 'edge-touch', reason: 'cut by design' }]);
  });
  it('rejects a malformed file', () => {
    expect(() => parseApproved({ waived: 'x' })).toThrow('array');
    expect(() => parseApproved({ waived: [{ part: 'body' }] })).toThrow('waived[0]');
  });
  it('marks only the problem with the same part and rule, and keeps every problem', () => {
    const problems = checkProblems([
      { id: 'body', passed: false, failures: [{ rule: 'edge-touch', message: 'm' }], needsRegeneration: true },
      { id: 'face', passed: false, failures: [{ rule: 'edge-touch', message: 'm' }] },
    ]);
    const out = applyWaivers(problems, [{ part: 'body', rule: 'edge-touch', reason: 'ok' }]);
    expect(out).toHaveLength(2);
    expect(out[0].waived).toEqual({ reason: 'ok' });
    expect(out[1].waived).toBeUndefined();
  });
});

describe('Iki notes', () => {
  it('collects "- " lines once, from compose and measure output', () => {
    const measure = '# layers\nrole size\n- hair_back: missing\n\n# checks\n\n- hair_back: missing\n- mouth_inner: 14% transparent\n';
    expect(parseLayerNotes('/path/a.png\n- hair_back: missing\n', measure)).toEqual(['hair_back: missing', 'mouth_inner: 14% transparent']);
  });
  it('reads the role of a note', () => {
    expect(noteRole('hair_back: missing')).toBe('hair_back');
    expect(noteRole('lash_lower_L: x')).toBe('lash_lower_L');
    expect(noteRole('lips: opening')).toBe('lips');
    expect(noteRole('nothing here')).toBeUndefined();
  });
});

const base: Report = {
  status: 'video', sheet: 'a.png', line: 'Hi', lineIsDefault: false, voice: 'af_heart', landmarks: 'l.json', landmarksIsDefault: true,
  steps: [{ name: 'detect parts', status: 'ok', seconds: 0.5 }], problems: [], video: { path: 'a.mp4', seconds: 4.2, bytes: 1000 },
};

describe('renderMarkdown', () => {
  it('says None for no problems and names the default landmarks', () => {
    const md = renderMarkdown(base);
    expect(md).toContain('## Known problems: 0');
    expect(md).toContain('None.');
    expect(md).toContain('default: the fox landmarks');
  });
  it('lists open problems and waived ones apart, and escapes table pipes', () => {
    const md = renderMarkdown({
      ...base,
      problems: [
        { source: 'part-check', part: 'body', rule: 'edge-touch', message: 'a|b', needsRegeneration: true, waived: { reason: 'by design' } },
        { source: 'layers', part: 'hair_back', message: 'missing' },
      ],
    });
    expect(md).toContain('## Known problems: 1');
    expect(md).toContain('| layers | hair_back |  | missing |');
    expect(md).toContain('## Waived by the approval file: 1');
    expect(md).toContain('| body | edge-touch | by design |');
  });
  it('states where a stopped run stopped', () => {
    const md = renderMarkdown({ ...base, status: 'stopped', video: undefined, stoppedAt: 'compose layers', stopReason: 'INVALID: x' });
    expect(md).toContain('stopped at **compose layers**');
    expect(md).toContain('INVALID: x');
  });
});
