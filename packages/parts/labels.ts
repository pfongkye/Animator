// Part labels the detector returns. Names match lab/chars/fox-parts*/cut-parts.mjs.
export const LABELS = [
  'face',
  'hair_front',
  'eyewhite',
  'iris',
  'brow',
  'nose',
  'mouth_keyed',
  'mouth_interior',
  'body',
  'unknown',
] as const;

export type Label = (typeof LABELS)[number];

// Names used in specs/M1-part-detection.md. They are aliases for lookup only.
// The detector never returns an alias. 'ear', 'arm', 'leg' and 'tail' have no
// detector label yet, so they map to 'unknown'.
export const LABEL_ALIASES: Record<string, Label> = {
  head: 'face',
  hair: 'hair_front',
  eye: 'eyewhite',
  eye_white: 'eyewhite',
  pupil: 'iris',
  eyebrow: 'brow',
  mouth: 'mouth_keyed',
  mouth_closed: 'mouth_keyed',
  mouth_open: 'mouth_interior',
  torso: 'body',
  ear: 'unknown',
  arm: 'unknown',
  leg: 'unknown',
  tail: 'unknown',
};

export function resolveLabel(name: string): Label {
  if ((LABELS as readonly string[]).includes(name)) return name as Label;
  return LABEL_ALIASES[name] ?? 'unknown';
}
