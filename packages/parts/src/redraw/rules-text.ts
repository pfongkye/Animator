// The ONE table of plain-words text per rule code. AI-guided mode (proposals) and the Known problems panel (PR C2)
// both read it, so a rule has one sentence everywhere. No imports: the front end can read it too.
//
// plain: what is wrong, for a novice.
// whatYouWillSee: what the viewer of the film sees if the problem stays. `whatYouWillSeeByLabel` replaces it for one part label.
//   The sentences come from the measured facts in lab/FINDINGS.md rounds 5 to 8.
// redraw: one sentence added to a redraw prompt for this rule, or null when a redraw does not help.

export interface RuleText {
  plain: string;
  whatYouWillSee: string;
  whatYouWillSeeByLabel?: Record<string, string>;
  redraw: string | null;
}

/** Part rules (packages/parts/src/rules.ts RULE_CODES) and composed rules (packages/parts/src/composed.ts). */
export const RULE_TEXT: Record<string, RuleText> = {
  'outline-closed': {
    plain: 'The dark outline has a gap, so the colour inside can leak out.',
    whatYouWillSee: 'Colour leaks out of the shape where the outline has a gap.',
    redraw: 'Draw the dark outline as one closed line all round the shape, with no gap.',
  },
  'mouth-green-flat': {
    plain: 'The green inside the mouth is not one flat colour.',
    whatYouWillSee: 'Green patches show on the lips when the mouth opens.',
    redraw: 'Fill the inside of the mouth with one flat colour, #00FF00, with no shading and no pattern.',
  },
  'mouth-corners': {
    plain: 'The mouth has small hooks or lines that stick out past its corners.',
    whatYouWillSee: 'Thin ticks show at both corners of the mouth.',
    redraw: 'End the mouth at the corners. Nothing may stick out past the corners.',
  },
  'edge-touch': {
    plain: 'This part runs off the edge of the picture, so some of it is missing.',
    whatYouWillSee: 'A flat cut-off edge shows where the part meets the edge of the drawing.',
    whatYouWillSeeByLabel: { body: 'The body ends in a cut-off edge at the bottom.' },
    redraw: 'Draw the whole part with a wide empty margin on every side. No pixel of the drawing may touch the border of the picture.',
  },
  'iris-centred': {
    plain: 'The coloured part of the eye sits off centre in the white of the eye.',
    whatYouWillSee: 'The eyes look off to one side, not straight ahead.',
    redraw: null,
  },
  'interior-no-outline': {
    plain: 'The inside of the mouth has a dark outline, and it must have none.',
    whatYouWillSee: 'A dark rim shows round the inside of the open mouth.',
    redraw: 'Draw the inside of the mouth with no outline round its edge.',
  },
  'lip-ticks': {
    plain: 'Thin dark spikes stand above the lip line of the mouth.',
    whatYouWillSee: 'Thin dark ticks, 1 to 2 px wide and 6 px tall, show above the lip line near both corners of the mouth.',
    redraw: null,
  },
  'chin-v': {
    plain: 'An orange wedge shows on the chin under the mouth.',
    whatYouWillSee: 'An orange wedge shows under the lower lip when the mouth closes.',
    redraw: 'Draw the muzzle and chin as one cream area under the mouth line, with no orange wedge or V point below the mouth.',
  },
};

export const plainText = (rule: string): string => RULE_TEXT[rule]?.plain ?? `The check ${rule} failed.`;

export function whatYouWillSee(rule: string, label?: string): string {
  const t = RULE_TEXT[rule];
  if (!t) return `The check ${rule} failed, and the film shows the problem.`;
  return (label && t.whatYouWillSeeByLabel?.[label]) || t.whatYouWillSee;
}
