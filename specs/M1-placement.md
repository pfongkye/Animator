# M1: Placement and proportions from the reference

Stage 2, step 4. See [docs/plan.md](../docs/plan.md). Depends on [M1-part-detection.md](M1-part-detection.md) and [M1-part-fixes.md](M1-part-fixes.md).

## Problem

Iki's `compose_layers_from_parts` (from `@ikijs/mcp`) places parts on a canvas 1100 px wide with a built-in default layout. It accepts a `layout` object per role: `{src, cx, cy, w}` in canvas px. Rounds 4 and 5 wrote the overrides by hand (`lab/chars/fox-parts/compose-args.json`, `lab/chars/fox-parts-v2/compose-args.json`):

| Round | Role | Override |
|---|---|---|
| 4 | `body` | `cx 550, cy 890, w 620` |
| 4 | `mouth_inner` (src `mouth_keyed.png`) | `cx 550, cy 596, w 100` (default 76 was too small) |
| 4 | `hair_front` | `cx 550, cy 335, w 16` |
| 5 | `body` | `cx 550, cy 765, w 620` |
| 5 | `hair_front` | `cx 550, cy 345, w 130` |

Without them, round 4's head floated above the body. In round 5 the tuft composed as a 660x500 wig and the body floated below the head. Defects remained after the round 5 overrides: the head looked narrow next to the body, the nose was small (20x21 px), the tuft sat above the head outline, and the body ended in a flat edge above the canvas bottom.

## Where the reference proportions come from

The reference is `assets/image_7fb3a3ac.jpg`: a 1024x1024 front-facing bust on a white background. Iki has no automatic landmark detection. Round 3 read landmarks by eye into `lab/chars/fox/landmarks.json` (canvas 1100 px).

Choice: the first version takes a landmarks file in the format of `lab/chars/fox/landmarks.json` as input. Reason: the file exists, it is checked in, and the format is already the one Iki's rig step reads. Automatic measurement from the reference picture is a later spec. The landmarks file for a new character is still written by hand until then, so this spec does not reach zero hand steps for new characters. It removes the hand `layout` overrides.

Target proportions from the fox landmarks (values computed from the file):

| Measure | Value |
|---|---|
| Head width (skull polygon x range 232 to 868) | 636 px |
| Eye spacing (iris centres 442 and 661) | 219 px, 34.4 % of head width |
| Nose box (502,632 to 598,698) | 96x66 px, 15.1 % of head width |
| Mouth box (422,662 to 678,736) | 256x74 px, 40.3 % of head width |
| Neck top y | 755 px |

## Scope

- A function `computeLayout(parts, landmarks, canvas)` in `packages/parts`, and a CLI `parts place <parts-dir> <landmarks.json> <out-layout.json>`.
- Input: the output folder of `parts detect` (after `parts fix`) and a landmarks file.
- Output: `layout.json`, a map from role to `{src, cx, cy, w}`, ready to paste into `compose_layers_from_parts` arguments. It covers every role: head, eyes, irises, brows, nose, mouth, mouth interior, front hair, body.
- Rules: each part's width is its landmark width. Its centre is the landmark box centre. The body width is the head width divided by the head-to-shoulder ratio 0.7 (see "Head and body ratio"). The body top overlaps the head at `neckTopY`. The body bottom reaches the canvas bottom (y = canvas height) when the body ends at the waist. See "Body bottom" for other body crops.
- `layout.json` also holds `warnings`: a list of `{role, message}` for parts that have no landmark.
- Out of scope: reading landmarks from the picture, regenerating parts, the approval step, changing Iki.

## Acceptance criteria

1. With the fox landmarks and the round 5 parts (`lab/chars/fox-parts-v2/parts/`), `parts place` writes a `layout.json` with an entry for every role in the scope list.
2. For each entry except the irises, `cx` and `cy` differ from the landmark box centre by at most 5 px. `w` differs from the landmark box width by at most 5 %. (5 px and 5 % are chosen tolerances, not measured.) Each iris `w` is the landmark iris width within 5 %. Each iris `cx, cy` is the centre of mass of its eye white (pixels with alpha above 8, the method of `measure_layers`), placed at the eye's layout, within 1 px. `compose_layers_from_parts` mirrors the eyewhite for `eye_L`. The landmark iris centre is not used: it was 3.1 px (x) and 7.5 px (y) from the right eye white's centre of mass, which `measure_layers` reports as a warning above 3 px (x) or 10 px (y).
3. Head width in the composed layout is 636 px within 5 %. Eye spacing is 34.4 % of head width within 2 percentage points. Nose width is 15.1 % of head width within 2 percentage points. Mouth width is 40.3 % of head width within 2 percentage points.
4. The body top is at or above `neckTopY` (755 px) and the body bottom is at the canvas bottom. No flat body edge shows above the canvas bottom.
4a. The body width `w` equals head width divided by 0.7, rounded to the nearest px. For the fox, 636 / 0.7 = 908.6, so `w 909`. Head width over body `w` is 0.70 within 0.01.
5. The `hair_front` bounding box lies inside the skull polygon top edge: its top y is at or below the skull top (y 296).
6. A `compose-args.json` built from `layout.json` contains no hand-written `layout` values. A test fails if a `layout` entry differs from `layout.json`.
7. Composing with `layout.json` and running `measure_layers` reports no warning that rounds 4 and 5 did not report. This one is checked by a CLI run on the fox parts, not by `npm test`.
8. A part with no landmark produces a `warnings` entry naming the role. `parts place` exits 0 with no warning, 1 with any warning, 2 on bad usage. `layout.json` is written in every case.
9. Unit tests cover criteria 1-6 and 8 and run in under 30 seconds with `npm test` in `packages/parts`.

## Head and body ratio

Chosen by the repository owner: head width / shoulder width = 0.7. This replaces the hand-set body `w 620`, which gave a head width of 636 over a body width of 620 (ratio 1.03). The ratio applies to the bust rig.

Measured on `assets/image_9300b2fd.png` (complete fox, 1024x1024, flat magenta #FF00FF), script `lab/measure-proportions.mjs`. Method: read pixels with sharp, treat a pixel as background when R > 200, B > 200 and G < 80, take the leftmost and rightmost foreground pixel of every row.

| Measure | Measured value |
|---|---|
| Ear tips top y | 82 |
| Feet bottom y | 942 |
| Total height, ear tips to feet | 861 px |
| Head width, cheek to cheek (widest row in y 250 to 340, row y 277, x 363 to 659) | 297 px |
| Narrowest row below the cheeks (y 348, x 427 to 596, neck behind chin) | 170 px |
| Head height, ear tips to y 348 | 267 px (31.0 % of total height) |
| Shoulder width, row y 472 (x 299 to 724), where the outline stops widening fast | 426 px |
| Widest row in y 440 to 520 (y 519) | 437 px |
| Widest row in y 600 to 760 (y 714, includes hands) | 469 px |
| Legs separate (row width falls from 432 at y 757 to 256 at y 772) | y 760 |
| Waist-up height, ear tips to y 760 | 679 px |

Ratios (measured): head width / shoulder width = 297 / 426 = 0.697. Against the widest shoulder row, 297 / 437 = 0.680. Head height / waist-up height = 267 / 679 = 0.39. Waist-up height / head width = 2.29.

The measured 0.697 is within 0.003 of the chosen 0.7. The chosen value is used.

Proportions for the bust rig are the waist-up values above. The full-body proportions (total height 861 px, head height 31.0 %) are kept for M4 and are not used here.

## Body bottom

"The body bottom reaches the canvas bottom" holds when the body part ends at the waist, at y 760 of the reference, 679 px below the ear tips. For a body that ends at the waist, the bottom edge is cropped by the canvas. For a body that includes legs (full body, M4), the part is taller than the space under the head and its bottom is its own feet. In that case `parts place` does not move the bottom to the canvas bottom. It places the body top at `neckTopY` and leaves the bottom where the part's height puts it. A flat edge above the canvas bottom is a failure only for the waist-up body.

## Open question

None. The head-to-body ratio is closed (chosen 0.7).
