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
- Rules: each part's width is its landmark width. Its centre is the landmark box centre. Exceptions: `nose` and `mouth_inner` (see "Nose and mouth", chosen). The body width is the head width divided by the head-to-shoulder ratio 0.7 (see "Head and body ratio"). The body top overlaps the head at `neckTopY`. The body bottom reaches the canvas bottom (y = canvas height) when the body ends at the waist. See "Body bottom" for other body crops.
- `layout.json` also holds `warnings`: a list of `{role, message}` for parts that have no landmark.
- Out of scope: reading landmarks from the picture, regenerating parts, the approval step, changing Iki.

## Acceptance criteria

1. With the fox landmarks and the round 6 parts (`lab/chars/fox-parts-v3/parts/`), `parts place` writes a `layout.json` with an entry for every role in the scope list.
2. For each entry except the irises, `nose` and `mouth_inner`, `cx` and `cy` differ from the landmark box centre by at most 5 px. `w` differs from the landmark box width by at most 5 %. (5 px and 5 % are chosen tolerances, not measured.) Each iris `w` is the landmark iris width within 5 %. Each iris `cx, cy` is the centre of mass of its eye white (pixels with alpha above 8, the method of `measure_layers`), placed at the eye's layout, within 1 px. `compose_layers_from_parts` mirrors the eyewhite for `eye_L`. The landmark iris centre is not used: it was 3.1 px (x) and 7.5 px (y) from the right eye white's centre of mass, which `measure_layers` reports as a warning above 3 px (x) or 10 px (y).
3. Head width in the composed layout is 636 px within 5 %. Eye spacing is 34.4 % of head width within 2 percentage points. Nose width is 15.1 % of head width within 2 percentage points. Mouth width is 34.3 % of head width within 1 percentage point (chosen, replaces 40.3 % within 2 points; see "Nose and mouth"). `nose` and `mouth_inner` keep `cx` within 5 px of the box centre. The nose `w` is within 5 % of the box width.
2a. Mouth: `w` is 0.85 times the landmark box width (`MOUTH_WIDTH_SCALE`, chosen), the part top is at the box top (within 1 px), and the upper lip line is within 5 px of the landmark corners (y 674). Nose: the bottom of the part (end of its vertical line) is on the middle of the mouth lip line at the centre column, within 1 px. The fox values (chosen): nose `cx 550, cy 626, w 96`, mouth_inner `cx 550, cy 724, w 218`. Composed on fox-parts-v3: the nose layer ends at y 677 at x 550, the lip line in `preview.png` ends at y 676, gap 1 px. The tolerance is 3 px (chosen). `lip-ticks` of `parts check-composed` on this layout: ok (limit 1 %).
4. The body top is at or above `neckTopY` (755 px) and the body bottom is at the canvas bottom. No flat body edge shows above the canvas bottom.
4a. The body width `w` equals head width divided by 0.7, rounded to the nearest px. For the fox, 636 / 0.7 = 908.6, so `w 909`. Head width over body `w` is 0.70 within 0.01.
5. The `hair_front` base rests on the face plate. Its `w` is `HAIR_FRONT_HEAD_RATIO` (0.2, chosen) of the head width: 127 for the fox. The row after its last opaque pixel in the centre column (`baseY`) lies `HAIR_FRONT_OVERLAP` (4 px, chosen) below the first opaque row of `face.png` in the centre column (`crownY`), within 1 px. Measured for fox-parts-v3: the plate crown is at y 367 and the round 6 tuft base was at y 359, a gap of 8 px at the centre and more at the sides, where the tuft base curves up. Without `crownY` or `baseY` (a part missing), the skull-top rule applies: the `hair_front` top is at or below the skull top. `boxCentred` (rounds 4 and 5) keeps the skull-top rule.
6. A `compose-args.json` built from `layout.json` contains no hand-written `layout` values. A test fails if a `layout` entry differs from `layout.json`.
7. Composing the fox-parts-v3 parts with `layout.json` and running `measure_layers` reports no warning that rounds 4 and 5 did not report. This one is checked by a CLI run on the fox parts, not by `npm test`.
8. A part with no landmark produces a `warnings` entry naming the role. `parts place` exits 0 with no warning, 1 with any warning, 2 on bad usage. `layout.json` is written in every case.
9. Unit tests cover criteria 1-6, 2a and 8 and run in under 30 seconds with `npm test` in `packages/parts`.

## Nose and mouth

Chosen after FEAT-002 (task parts-ticks-nose-line). Two measurements drove the change.

Nose. The nose part (`nose.png`, 90x96) is a body (rows 0 to 62) and a vertical line (rows 62 to 96). The landmark nose box is 96x66. Centred on the box at w 96, the part is 102 px tall (y 614 to 716). Its line ends at y 716 while the lip line of the redrawn mouth is at y 645 to 650, 66 px above the line end. The line crossed the mouth opening and showed below the cream (`mouth-widths/w256-trimmed.png`). Chosen: the nose keeps the box width (96 px, 15.1 % of head width) and its vertical position follows the mouth. The line end is on the lip line. The nose body is then at y 574 to 640, above its landmark box (632 to 698). Its centre is 39 px from the box centre. The 5 px centre tolerance does not apply to `nose` `cy`. Without a lip line in `mouth_keyed.png` the nose is centred on its box and `parts place` warns.

Mouth. The landmark mouth box (256x74) is the open smile of the reference. The redrawn `mouth_keyed.png` is 541x306 and has its closed upper line at rows 32 to 46 of the centre column. Two numbers decide its width and position:

- Width. `lip-ticks` (limit 1 %) on fox-parts-v3: w 200 0 %, w 215 to 218 ok (under 1 %), w 219 1.4 %, w 220 1.4 %, w 230 1.7 %, w 243 2.1 %, w 256 2.7 %. Width 256 (40.3 % of head width) fails the check. Chosen: w 218, the largest width that passes (0.85 times 256, 34.3 % of head width). This changes criterion 3: mouth 34.3 % within 1 point replaces 40.3 % within 2 points. Margin: w 218 is the last passing width and w 219 measures 1.4 %, so there is a 1 px margin. Kept at 218 because the committed v3 rig, clip and poses were built at 218, and the trimmed crop is a committed file, so the 1 px risk applies only if the parts are regenerated. After regenerating the parts, run `parts check-composed` and lower `MOUTH_WIDTH_SCALE` (w 215 passes) if it fails. The 2.7 % and width figures come from runs in `/projects/sandbox/animation-lab` outside this repo: `lab/chars/fox-parts-v3/layers/` (Iki output, 1100x1100 PNGs) is not committed, as for `fox` and `pip`. The recorded outputs are `lab/chars/fox-parts-v3/check-composed-output.txt` and `compose-output.txt`. The width is measured on the landmark box width, not on the trimmed crop or on the green opening. The trimmed crop is 541 px wide where the untrimmed one was 603, so a fixed `w` draws the trimmed mouth 1.11 times larger. The green opening of the part is 511 px wide, 203 px composed at w 218.
- Position. The part top is at the box top (y 662). The upper lip line then sits at y 675 at the corners, 1 px from the landmark corners (674). Centred on the box (cy 699) the line was at y 645 to 650, 25 px above the corners.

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

## Forehead tuft (round 7)

Round 6 placed `hair_front` with its top at the skull top of the landmark file (y 296) and shrank it to w 88 (cx 550, cy 330). The skull polygon of `lab/chars/fox/landmarks.json` is a hand polygon of the head including the ear base. Its top (y 296) is 71 px above the crown of the head plate in `face.png` between the ears (y 367 at the centre column of the composed face). The tuft base (the lowest opaque row of the centre column of `hair_front.png`, row 111 of 120) ended at y 359, so the tuft floated 8 px above the crown at the centre in every pose and clip frame. Crops: `lab/chars/fox-parts-v3/diagnosis/tuft-before-after-rest-x6.png`, `tuft-before-after-turn-p30-x6.png`.

Chosen: the placement reads the two rows from the part PNGs (`PartSize.crownY` for `face`, `PartSize.baseY` for `hair_front`, both in `readPartSizes`) and puts the tuft base 4 px under the crown (the tuft is drawn over the face, so the overlap hides the join). Width 0.2 of the head width: 127 px (round 5 hand layout: w 130, round 6: w 88). New layout: `hair_front` cx 550, cy 329, w 127 (was cy 330, w 88). All other layout entries are unchanged.

### Tuft join (round 8)

The base of `hair_front.png` is a pointed strand with notches. At rest the tuft touched the head outline only at x 540 to 553. Gaps from the tuft bottom to the crown (round 7): 48 px at x 485, 27 at x 500, 19 at x 520, 6 at x 560, 14 at x 580, 34 at x 600. The crown of `face.png` in the tuft columns lies at y 367 (centre) to y 375 (outer columns). The first attempt of round 8 filled each column to the centre row of the tuft box. It left a flat unoutlined block with vertical-looking sides, at turn +30 a parallelogram. It is replaced.

Chosen: a part fix, `parts fix-tuft <parts-dir> <layout.json>` (`packages/parts/src/tuft-fix.ts`; see [M1-part-fixes.md](M1-part-fixes.md)). It fills `hair_front.png` against the head, not against its own box:

- The floor of each column is the crown of `face.png` in that column plus `HAIR_FRONT_OVERLAP` (4 px), converted to `hair_front` rows through the layout transform (`face` cx 550, cy 541, w 636; `hair_front` cx 550, cy 329, w 127). The floor is row 111 at the centre column and 113 to 116 at the outer columns.
- The side edges rise `TUFT_EDGE_SLOPE` rows per column from the outermost columns (2, chosen). The old silhouette falls 1 to 2 rows per column there, so the new edge continues it. No side is vertical.
- Columns that end above the centre column get `TUFT_TURN_MARGIN` more rows (4, chosen), because the head plate shifts under the tuft at turn +/-30 (turn -30 left 4 columns with 0.75 to 1.75 px of gap at a margin of 0).
- Painted pixels within `TUFT_OUTLINE_RADIUS` (2.5 px, chosen) of a transparent pixel take the outline colour, the mean of the dark opaque pixels of the part (alpha 200 or more, red under 160). Anti-aliased old edge pixels that touch the fill become opaque in that colour.
- The centre column does not change: `baseY`, `HAIR_FRONT_OVERLAP` (4) and the layout stay (`hair_front` cx 550, cy 329, w 127). Rejected: raising `HAIR_FRONT_OVERLAP` to about 19, which puts the strand point 28 px above the brow tops (y 419.6) and moves every pose layout.

Measured after (crop view x 0, y 200, w 320, h 180, AngleX, AngleY, AngleZ forced to the pose, background = alpha under 128). Per canvas column inside the tuft span, background between the tuft and the head:

| Pose | Columns with 1 px or more, before | after | Mean gap, before | after |
|---|---|---|---|---|
| rest | 54 of 126 | 26 of 127 | 14.1 px | 8.3 px |
| turn +30 | 60 of 134 | 33 of 131 | 14.4 px | 9.5 px |
| turn -30 | 63 of 134 | 39 of 124 | 15.6 px | 13.1 px |

At rest the columns x 518 to 592 have 0 px of gap (one column with 0.75 px). At turn +30 the columns x 524 to 595 have 0 px. At turn -30 the base has 4 columns with 0.75 to 1.75 px. The remaining gap columns are the triangles outside the slanted sides, under the outer wings (x 488 to 517 and x 593 to 614 at rest, up to 59.8 px at the outermost column). Those columns hold the wing tips, not the base. Tuft lowest row: y 376, brow tops y 419.6. The poses `rest`, `turn-p30`, `turn-m30` and `nod` show no overlap with brows or eyes. `measure_layers` reports only `hair_back: missing`.

Crops: `docs/pr-screenshots/fox-round8/tuft-before-after.png` (left before, right after; top rest, bottom turn +30).

## Wide shot framing (round 8)

The body bottom is at layout y 1100, the canvas bottom, as criterion 4 requires. The clip camera of `lab/spikes/iki/render-fox-parts-v3.mjs` started at view y 20 with h 1150, so its bottom was layout y 1105 and frames 0 to 8 showed 2 rows of background under the body. Chosen: the camera centre is `y = 25 + 60 * e` (was 20), so the bottom is `1100 - 260 * e`. The view stays inside the canvas for the whole clip and stays 16:9 at 1280x720. The body width stays 909. A probe render at the start view shows 0 background pixels in the last 5 screen rows. Image: `docs/pr-screenshots/fox-round8/body-before-after.png`.
