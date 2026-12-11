# M1: Part checks against Iki rules

Stage 2, step 2. See [docs/plan.md](../docs/plan.md). Depends on [M1-part-detection.md](M1-part-detection.md).

## Problem

Part failures were found by eye in rounds 3-5 and fixed by hand. Each failure needs a machine-readable reason so later steps can fix it or regenerate only that part.

Note: `lab/chars/fox-parts-v2/` arrives on `main` with PR #4. Criterion 1 needs it.

## Scope

- A function `checkPart(part, rules)` in `packages/parts`, and a CLI `parts check <parts-dir>`.
- Input: the output folder of `parts detect`.
- Output: `checks.json`. One entry per part: `id`, `label`, `passed` (boolean), and `failures`, a list of `{rule, message, measured, limit}`.
- Rules, each with a stable `rule` code:

| Code | Rule |
|---|---|
| `outline-closed` | The part outline has no gap. Test: flood fill from outside does not reach inner pixels. |
| `mouth-green-flat` | Mouth interior is flat green (#00FF00 within a tolerance of 24 per channel) with no gradient or shading. |
| `mouth-corners` | No pixel lies past the left and right mouth corners (outline end points). |
| `edge-touch` | No opaque pixel lies on the image edge of the crop. |
| `iris-centred` | Iris centroid lies within 10% of the eye-white width from the eye-white centroid. |

- Rules apply to the labels they name. `mouth-*` rules apply to mouth labels, `iris-centred` to the iris and eye pair.
- Out of scope: fixing parts, regenerating parts.

## Acceptance criteria

1. Every part from the fox parts in `lab/chars/fox-parts-v2/parts/` that was accepted in round 5 passes all rules that apply to it.
2. For each rule, the test set has one part that fails it. A fixture is made by editing a passing part: open the outline, add a gradient to the mouth, extend a pixel past a mouth corner, add an opaque pixel on the crop edge, shift the iris by 20% of the eye-white width.
3. Each fixture fails exactly the rule it was built for. `failures[].rule` equals the expected code and no other rule fails.
4. Each failure message names the part id, the rule, the measured value and the limit. Example: `mouth-1: mouth-green-flat: 41 per channel measured, limit 24`.
5. `parts check` exits 0 when all parts pass and 1 when any fails. `checks.json` is written in both cases.
6. Rule limits are constants in `packages/parts/rules.ts`, not inline numbers.
7. Unit tests cover criteria 1-5 and run in under 30 seconds with `npm test` in `packages/parts`.
