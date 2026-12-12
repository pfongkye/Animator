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
- Rules: each part's width is its landmark width. Its centre is the landmark box centre. The body top overlaps the head at `neckTopY`. The body bottom reaches the canvas bottom (y = canvas height).
- `layout.json` also holds `warnings`: a list of `{role, message}` for parts that have no landmark.
- Out of scope: reading landmarks from the picture, regenerating parts, the approval step, changing Iki.

## Acceptance criteria

1. With the fox landmarks and the round 5 parts (`lab/chars/fox-parts-v2/parts/`), `parts place` writes a `layout.json` with an entry for every role in the scope list.
2. For each entry, `cx` and `cy` differ from the landmark box centre by at most 5 px. `w` differs from the landmark box width by at most 5 %. (5 px and 5 % are chosen tolerances, not measured.)
3. Head width in the composed layout is 636 px within 5 %. Eye spacing is 34.4 % of head width within 2 percentage points. Nose width is 15.1 % of head width within 2 percentage points. Mouth width is 40.3 % of head width within 2 percentage points.
4. The body top is at or above `neckTopY` (755 px) and the body bottom is at the canvas bottom. No flat body edge shows above the canvas bottom.
5. The `hair_front` bounding box lies inside the skull polygon top edge: its top y is at or below the skull top (y 296).
6. A `compose-args.json` built from `layout.json` contains no hand-written `layout` values. A test fails if a `layout` entry differs from `layout.json`.
7. Composing with `layout.json` and running `measure_layers` reports no warning that rounds 4 and 5 did not report. This one is checked by a CLI run on the fox parts, not by `npm test`.
8. A part with no landmark produces a `warnings` entry naming the role. `parts place` exits 0 with no warning, 1 with any warning, 2 on bad usage. `layout.json` is written in every case.
9. Unit tests cover criteria 1-6 and 8 and run in under 30 seconds with `npm test` in `packages/parts`.

## Open question

Round 5 left the head narrow next to the body. Criterion 3 fixes head width to the landmark skull width, but the body width (620 px in both rounds) has no landmark. This spec keeps `w 620` for the body until the repository owner gives a target head-to-body ratio.
