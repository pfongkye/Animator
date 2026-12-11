import type { Label } from '../labels.js';

/** Position-independent features of one part. No x, y or edge-contact feature is used. */
export interface Features {
  area: number;
  width: number;
  height: number;
  aspect: number; // width / height
  fill: number; // area / (width * height)
  r: number; // mean color of the part pixels, 0-255
  g: number;
  b: number;
  white: number; // share of pixels with min(r,g,b) > 200
  green: number; // share of pixels with g > r + 30 and g > b + 30
  dark: number; // share of pixels with max(r,g,b) < 70
}

// Membership in [lo, hi]: 1 inside, falling linearly to 0 at `soft` outside.
function band(v: number, lo: number, hi: number, soft: number): number {
  const d = v < lo ? lo - v : v > hi ? v - hi : 0;
  return Math.max(0, 1 - d / soft);
}
const atLeast = (v: number, lo: number, soft: number) => band(v, lo, Infinity, soft);
const atMost = (v: number, hi: number, soft: number) => band(v, -Infinity, hi, soft);

type Rule = (f: Features) => number;

const lum = (f: Features) => 0.299 * f.r + 0.587 * f.g + 0.114 * f.b;
const skin = (f: Features) =>
  Math.min(atLeast(f.r, 200, 20), band(f.g, 110, 175, 30), band(f.b, 60, 130, 30), atMost(f.white, 0.5, 0.2));

const RULES: Record<Exclude<Label, 'unknown'>, Rule> = {
  mouth_keyed: (f) => Math.min(atLeast(f.green, 0.3, 0.2), atLeast(f.area, 5000, 3000)),
  eyewhite: (f) =>
    Math.min(
      atLeast(f.white, 0.4, 0.2),
      atMost(f.green, 0.1, 0.1),
      atLeast(lum(f), 150, 40),
      band(f.fill, 0.5, 0.9, 0.2),
      band(f.aspect, 1, 2, 0.4),
      band(f.area, 3000, 30000, 8000),
    ),
  iris: (f) =>
    Math.min(
      atLeast(f.dark, 0.3, 0.15),
      atLeast(f.fill, 0.65, 0.15),
      band(f.aspect, 0.85, 1.18, 0.15),
      atLeast(f.area, 4000, 2000),
    ),
  nose: (f) =>
    Math.min(
      atLeast(f.dark, 0.6, 0.2),
      band(f.aspect, 0.6, 2.0, 0.4),
      band(f.fill, 0.4, 0.9, 0.15),
      band(f.area, 1500, 6000, 1500),
    ),
  brow: (f) =>
    Math.min(
      atLeast(f.dark, 0.6, 0.2),
      band(f.aspect, 2.2, 4, 0.6),
      band(f.fill, 0.25, 0.5, 0.1),
      band(f.area, 1500, 10000, 1000),
    ),
  hair_front: (f) =>
    Math.min(atLeast(f.r, 200, 40), atMost(f.g, 130, 40), atMost(f.b, 80, 40), atMost(f.white, 0.1, 0.1), atLeast(f.area, 3000, 1500)),
  mouth_interior: (f) =>
    Math.min(
      atLeast(f.r, 140, 40),
      atMost(f.g, 130, 30),
      atMost(Math.abs(f.b - f.g), 15, 15),
      band(f.aspect, 1.5, 3, 0.5),
      atLeast(f.area, 5000, 3000),
      atMost(f.dark, 0.05, 0.1),
    ),
  face: (f) => Math.min(skin(f), atLeast(f.dark, 0.03, 0.02), band(f.aspect, 0.8, 1.25, 0.2), atLeast(f.area, 20000, 10000)),
  body: (f) => Math.min(skin(f), atMost(f.dark, 0.02, 0.03), atLeast(f.area, 20000, 10000)),
};

export interface Classification {
  label: Label;
  confidence: number;
}

/**
 * Picks the rule with the highest score. The score is the minimum of its feature memberships.
 * A runner-up with a score above 0 lowers the confidence by up to half of that score.
 * A best confidence under 0.5 gives `unknown` with confidence capped at 0.49.
 */
export function classify(f: Features): Classification {
  const scored = (Object.keys(RULES) as (keyof typeof RULES)[])
    .map((label) => ({ label, score: RULES[label](f) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  const confidence = best.score * (1 - 0.5 * scored[1].score);
  if (confidence < 0.5) return { label: 'unknown', confidence: Math.min(0.49, best.score) };
  return { label: best.label, confidence: Math.round(confidence * 1000) / 1000 };
}
