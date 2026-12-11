# M1: Part detection on a parts sheet

Stage 2, step 1. See [docs/plan.md](../docs/plan.md).

## Problem

`lab/chars/fox-parts/cut-parts.mjs` and `lab/chars/fox-parts-v2/cut-parts.mjs` cut parts at fixed grid coordinates written by hand for one sheet. A new sheet needs new coordinates.

Note: `lab/chars/fox-parts-v2/` arrives on `main` with PR #4. Criteria 2 needs it.

## Scope

- A TypeScript package `packages/parts` with a function `detectParts(image, options)`.
- Input: a parts sheet image (PNG or JPEG) on a flat background of one color (magenta in the current sheets).
- Method: estimate the background color from the image border, mask pixels that differ from it, take connected components, drop components under a minimum area, and merge components that belong to one part (an eye white and its iris).
- Output: a JSON list. Each item has `id`, `bbox` (x, y, width, height in pixels), `label` and `confidence` (0 to 1).
- Labels are the Iki part names the existing rigs use: head, eye, iris, mouth variants, ear, body, arm, leg, tail. Labels come from shape and position on the sheet. The label list is in `packages/parts/labels.ts`.
- A part the detector cannot label gets the label `unknown` and a confidence under 0.5. It is never dropped.
- Writes one cropped PNG per part with transparent background to an output folder.
- Out of scope: checking part quality (see [M1-part-checks.md](M1-part-checks.md)), fixing parts, placement.

## Acceptance criteria

1. On `assets/image_2d6cf6ec.jpg`, `detectParts` finds every part that `lab/chars/fox-parts/cut-parts.mjs` cuts. Each detected bbox overlaps the hand-cut bbox with IoU of at least 0.9.
2. The same holds for `assets/image_fa0f2925.jpg` against `lab/chars/fox-parts-v2/cut-parts.mjs`.
3. Each part from criteria 1 and 2 has the same label as in the hand-cut script.
4. A sheet with its parts moved to different positions gives the same labels and the same cropped part pixels. A test creates this sheet by permuting the crops of the first sheet.
5. A blank sheet returns an empty list and exit code 0.
6. A part with no label match is returned as `unknown`.
7. Unit tests cover criteria 1-6. They run in under 30 seconds with `npm test` in `packages/parts`.
8. A CLI `parts detect <sheet> <out-dir>` writes `parts.json` and the crops, and prints one line per part: `id label confidence bbox`.
