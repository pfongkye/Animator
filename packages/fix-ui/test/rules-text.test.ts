// The one plain-words table (server/rules-text.ts) and the redraw prompts (server/prompts.ts).
import { describe, expect, it } from 'vitest';
import { RULE_CODES } from '../../parts/src/rules.js';
import { buildPrompt, COMMON_RULES, PART_TEXT } from '../../parts/src/redraw/prompts.js';
import { RULE_TEXT, plainText, whatYouWillSee } from '../../parts/src/redraw/rules-text.js';

/** Codes of the composed rules (packages/parts/src/composed.ts). */
const COMPOSED_CODES = ['lip-ticks', 'chin-v'];
const ALL = [...RULE_CODES, ...COMPOSED_CODES];

describe('rules-text table', () => {
  it('has a plain sentence and a what-you-will-see sentence for every rule code of the parts package', () => {
    expect(ALL).toHaveLength(8);
    for (const code of ALL) {
      expect(RULE_TEXT[code], code).toBeDefined();
      expect(RULE_TEXT[code].plain.length, `${code} plain`).toBeGreaterThan(10);
      expect(RULE_TEXT[code].whatYouWillSee.length, `${code} what you will see`).toBeGreaterThan(10);
    }
    expect(Object.keys(RULE_TEXT).sort()).toEqual([...ALL].sort());
  });

  it('uses the sentences of the spec', () => {
    expect(plainText('edge-touch')).toBe('This part runs off the edge of the picture, so some of it is missing.');
    expect(whatYouWillSee('edge-touch', 'body')).toBe('The body ends in a cut-off edge at the bottom.');
    expect(whatYouWillSee('edge-touch', 'face')).not.toBe(whatYouWillSee('edge-touch', 'body'));
  });

  it('has no hedge word, no em dash and ends each sentence with a full stop', () => {
    const texts = Object.values(RULE_TEXT).flatMap((t) => [t.plain, t.whatYouWillSee, ...Object.values(t.whatYouWillSeeByLabel ?? {}), ...(t.redraw ? [t.redraw] : [])]);
    for (const s of texts) {
      expect(s, s).not.toMatch(/\b(should|likely|robust|various|probably)\b|\u2014/i);
      expect(s.endsWith('.'), s).toBe(true);
    }
  });
});

describe('redraw prompts', () => {
  it('carry the common rules for every part label', () => {
    for (const label of [...Object.keys(PART_TEXT), 'unknown']) {
      const p = buildPrompt(label, ['edge-touch']);
      for (const rule of COMMON_RULES) expect(p).toContain(rule);
      expect(p).toContain('#FF00FF');
      expect(p).toContain('bottom-right corner');
      expect(p).toContain('No text');
      expect(p).toContain('touch');
      expect(p).toContain(RULE_TEXT['edge-touch'].redraw!);
    }
  });

  it('mouth: dark outline, nothing past the corners, flat #00FF00 inside, lower lip patch without outline', () => {
    const p = buildPrompt('mouth_keyed', ['mouth-corners']);
    expect(p).toContain('medium dark outline all round');
    expect(p).toContain('nothing past the corners');
    expect(p).toContain('#00FF00');
    expect(p).toContain('lower lip is a patch with no outline');
  });

  it('face: one cream muzzle and chin, no orange wedge below the mouth', () => {
    const p = buildPrompt('face', ['chin-v']);
    expect(p).toContain('one cream area under the mouth line');
    expect(p).toContain('no orange wedge');
  });

  it('adds nothing for a rule with no redraw sentence', () => {
    expect(buildPrompt('iris', ['iris-centred'])).toBe(buildPrompt('iris', []));
  });
});
