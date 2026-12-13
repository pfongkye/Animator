import type { Label } from '../labels.js';
import { EDGE_BAND } from './mouth-fixes.js';

/**
 * interior-no-outline: luminance under which an edge-band pixel of mouth_interior counts as outline, 0 to 255.
 * Chosen: 60. The cavity fill has luminance 60 to 90, so the outline cutoff 90 counted the fill as dark.
 */
export const INTERIOR_OUTLINE_LUMINANCE = 60;

/**
 * interior-no-outline: most dark pixels in the edge band of mouth_interior, in percent. Chosen: 40.
 * Measured at luminance 60: sheet 1 73.1 before the clean fix and 22.3 after, sheet 2 0.1.
 */
export const INTERIOR_OUTLINE_MAX = 40;

/**
 * lip-ticks: columns of the drawn lip line, in percent, that may be a spike. Chosen: 1.
 * Measured: fox-parts-v3 composed 2.7 (7 of 259 columns), fox-parts-v2 0, fox-parts 0. Composition-level rule: Iki's closed-mouth redraw puts the ticks in preview.png, not in any part or layer file.
 */
export const LIP_TICKS_MAX_PERCENT = 1;
/** lip-ticks: a column is a spike when its line top is this many px above both columns LIP_TICK_OFFSET away. Chosen: 3. */
export const LIP_TICK_MIN_RISE = 3;
/** lip-ticks: distance in columns to the two reference columns. Chosen: 3. Ticks are 1 to 2 columns wide. */
export const LIP_TICK_OFFSET = 3;
/** lip-ticks: rows above and below the lip_upper box that the column scan covers. Chosen: 24. */
export const LIP_TICK_SEARCH = 24;

/**
 * chin-v: red minus blue at or above which an opaque face pixel is orange fur. Chosen: 50. Measured on fox-parts-v3 face.png: the cream muzzle is at 34 or under, the orange V at 170 or over.
 */
export const CHIN_ORANGE_MIN = 50;
/**
 * chin-v: most orange face pixels under the upper lip line, inside the mouth columns. Chosen: 10.
 * Measured on the fox-parts-v3 composed face layer (rows 692 to 778, columns 441 to 658): 5227 before the fix, 1 after (one resampling pixel at x 516, y 734). Composition-level rule: the V is in face.png but only shows when a closed mouth uncovers it.
 */
export const CHIN_V_MAX_PIXELS = 10;

/** chin-v: rows under the lip_upper box that the count skips. Chosen: 5. Iki's resampling blurs the legitimate orange to cream edge at the lip line over rows 687 to 691 (box bottom 686). */
export const CHIN_V_EDGE_ROWS = 5;

/** Codes of the Iki part rules. They are stable: later steps match on them. */
export const RULE_CODES = ['outline-closed', 'mouth-green-flat', 'mouth-corners', 'edge-touch', 'iris-centred', 'interior-no-outline'] as const;
export type RuleCode = (typeof RULE_CODES)[number];

export interface Rules {
  /** Pixels with alpha at or above this are opaque (0-255). */
  opaqueAlpha: number;
  /** Opaque pixels with luminance under this are outline pixels (0-255). */
  outlineLuminance: number;
  /** Fill pixels this close (Chebyshev, px) to a non-fill pixel are not core. Core pixels are the inner pixels. */
  coreDepth: number;
  /** outline-closed: most core pixels of the main fill that the outside flood fill may reach. */
  maxLeakedPixels: number;
  /** mouth-green-flat: fill color. */
  mouthGreen: readonly [number, number, number];
  /** mouth-green-flat: most a core pixel may differ from mouthGreen in any one channel. */
  mouthGreenTolerance: number;
  /** mouth-corners: most the mouth may extend past the fill at either end, in percent of the fill width. */
  mouthCornerOverhangPercent: number;
  /** edge-touch: most opaque pixels on the image edge. */
  maxEdgePixels: number;
  /** iris-centred: most the iris centroid may be off the eye-white centroid, in percent of the eye-white width. */
  irisOffsetPercent: number;
  /** interior-no-outline: width of the edge band, in px. */
  edgeBand: number;
  /** interior-no-outline: luminance under which an edge-band pixel counts as outline. */
  interiorOutlineLuminance: number;
  /** interior-no-outline: most opaque pixels of the edge band that may be darker than interiorOutlineLuminance, in percent. */
  interiorOutlinePercent: number;
  /** Labels each rule applies to. */
  applies: Record<RuleCode, readonly Label[]>;
}

const ALL_LABELS: readonly Label[] = [
  'face', 'hair_front', 'eyewhite', 'iris', 'brow', 'nose', 'mouth_keyed', 'mouth_interior', 'body', 'unknown',
];

export const DEFAULT_RULES: Rules = {
  opaqueAlpha: 128,
  outlineLuminance: 90,
  coreDepth: 5,
  maxLeakedPixels: 0,
  mouthGreen: [0, 255, 0],
  mouthGreenTolerance: 24,
  mouthCornerOverhangPercent: 5,
  maxEdgePixels: 0,
  irisOffsetPercent: 10,
  edgeBand: EDGE_BAND,
  interiorOutlineLuminance: INTERIOR_OUTLINE_LUMINANCE,
  interiorOutlinePercent: INTERIOR_OUTLINE_MAX,
  applies: {
    // Parts drawn with a closed dark outline. hair_front, body and mouth_interior have an open or no outline.
    // eyewhite is left out: its lid line ends in a light tip at the tear duct, so it is open by design.
    'outline-closed': ['face', 'iris', 'brow', 'nose', 'mouth_keyed'],
    // mouth_keyed holds the flat green fill. mouth_interior is the cavity with teeth and tongue.
    'mouth-green-flat': ['mouth_keyed'],
    'mouth-corners': ['mouth_keyed'],
    'edge-touch': ALL_LABELS,
    'iris-centred': ['iris'],
    // Iki: the interior has no lips and no outline of any colour.
    'interior-no-outline': ['mouth_interior'],
  },
};
