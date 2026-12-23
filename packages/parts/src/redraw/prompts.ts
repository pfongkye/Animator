// Redraw prompts. One builder for all parts: the common rules, the part text, then one sentence per failed rule from the rules-text table.
// Sources: specs/M1-part-fixes.md (face prompt), lab/FINDINGS.md, docs/plan.md step 5.
import { RULE_TEXT } from './rules-text.js';

/** Rules every part prompt carries. */
export const COMMON_RULES = [
  'Plain magenta background, #FF00FF, one flat colour.',
  'Wide empty margins on every side. Nothing touches the border of the picture.',
  'Keep the bottom-right corner empty.',
  'No text, no letters, no labels, no signature.',
  'Match the style, colours and line weight of the attached reference image.',
];

/** What to draw and what to leave out, per part label. */
export const PART_TEXT: Record<string, string> = {
  face: 'Draw only the head plate of the character. Draw the muzzle and chin as one cream area under the mouth line, with no orange wedge or V point below the mouth. No hair tuft, no body.',
  mouth_keyed: 'Draw only the mouth, open, seen from the front. A medium dark outline all round, with nothing past the corners. Inside the mouth one flat colour, #00FF00. The lower lip is a patch with no outline. No teeth, no tongue, no face.',
  mouth_interior: 'Draw only the inside of the open mouth: teeth, tongue and dark cavity. No outline round the edge. No lips, no face.',
  body: 'Draw only the body of the character, seen from the front, from the neck down to the bottom. The whole body is inside the picture and ends in a rounded bottom edge. No head.',
  hair_front: 'Draw only the front tuft of hair. No head, no face.',
  eyewhite: 'Draw only one eye white. No iris, no brow, no face.',
  iris: 'Draw only one iris, round, centred in its own picture. No eye white, no lashes.',
  brow: 'Draw only one eyebrow. No eye, no face.',
  nose: 'Draw only the nose. No mouth, no face.',
};

/** Prompt for the part `label` that failed the rules in `rules`. */
export function buildPrompt(label: string, rules: string[]): string {
  const lines = [
    `Redraw one part of a cartoon character: ${label.replace(/_/g, ' ')}.`,
    PART_TEXT[label] ?? 'Draw only this part, nothing else.',
    ...COMMON_RULES,
  ];
  for (const r of rules) {
    const s = RULE_TEXT[r]?.redraw;
    if (s) lines.push(s);
  }
  return lines.join('\n');
}
