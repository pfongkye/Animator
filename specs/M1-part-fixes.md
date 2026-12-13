# M1: Automatic part fixes

Stage 2, step 3. See [docs/plan.md](../docs/plan.md). Depends on [M1-part-checks.md](M1-part-checks.md) and [M1-part-detection.md](M1-part-detection.md).

## Problem

Rounds 4 and 5 fixed parts by hand in `lab/chars/fox-parts/cut-parts.mjs` and `lab/chars/fox-parts-v2/cut-parts.mjs`:

- Mouth corner hook flicks (sheet 1): a strip `FLICK_W` px wide was cleared at each end of the mouth outline. `packages/parts` multiplies `FLICK_W` and the other three `FLICK_` sizes by max(sheet scale, opaque width / `FLICK_REF_WIDTH` (275)), so wider mouths get a wider strip.
- Mouth interior outline (sheet 1): the interior was eroded and its colours grown back out.
- Magenta despill: limited to a 3 px edge band, because despill everywhere turned the pink tongue orange. Skipped for `mouth_interior`.
- Body cut exclusion (sheet 2): a hand-coded 140x33 px rectangle. `packages/parts` no longer needs it, because it uses connected components.
- `hair_front` placeholder (round 4): a 16x8 px patch of crown orange, because Iki's composer rejects an empty `hair_front.png`. Round 5 has a real tuft.

Two fixes exist in `packages/parts` as opt-in flags: `trimMouthFlicks` (`--trim-mouth-flicks`) and `cleanMouthInterior` (`--clean-mouth-interior`). Nothing decides when to apply them. Known defect: on sheet 1 the cleaned `mouth_interior` fails `edge-touch` with 201 px, because the fill reaches the crop edge. The hand-cut `lab/chars/fox-parts/parts/mouth_interior.png` has the same 201 px. Fixed: the clean fix now adds its 14 padded top rows above the canvas, and the crop pad is added after it.

## Scope

- A function `fixPart(part, failures)` in `packages/parts`, and a CLI `parts fix <parts-dir>`.
- Input: the output folder of `parts detect` and its `checks.json`.
- A fix runs only for a part with a failure whose rule code has a fix in the table. Without a failure, no pixel changes.

| Rule code | Fix |
|---|---|
| `mouth-corners` | Trim mouth flicks. |
| `interior-no-outline` on `mouth_interior` (sheet 1 leftover outline) | Clean mouth interior. |

- New rule `interior-no-outline`, added to `packages/parts/src/rules.ts` as part of this spec and applied only to `mouth_interior`. Iki's part rules say the interior has no lips and no outline of any colour. The existing `outline-closed` rule checks the opposite (a closed outline must exist) and does not run on `mouth_interior`.
  - Measure: the share of opaque pixels in the outer 3 px edge band of the part with luminance under 60. The cutoff is a named constant `INTERIOR_OUTLINE_LUMINANCE` in `packages/parts/src/rules.ts`. It is chosen. `outlineLuminance` stays 90 for the other rules.
  - Limit: 40 % dark pixels, a named constant `INTERIOR_OUTLINE_MAX` in `packages/parts/src/rules.ts`. This value is chosen. 40 lies between 22.3 and 73.1. The first chosen values, 5 % and 75 %, were set against cutoff 90.
  - Measured: the cavity fill has luminance 60 to 90, so cutoff 90 counted the fill as dark and the limit had to be 75 %. At cutoff 60 sheet 1 measures 73.1 % before the fix and 22.3 % after. Sheet 2 measures 0.1 %.
  - The rule code is added to `RULE_CODES`, with a unit test.
- Magenta despill runs on every part that has magenta pixels in the 3 px edge band. It is skipped for `mouth_interior`. It does not depend on a failure.
- After fixing, `parts fix` runs the checks again and rewrites `checks.json`. It writes `fixes.json`: one entry per fixed part, with `id`, `fix`, `rule`, `before` and `after` (measured values).
- A part that still fails after the fix is marked `"needsRegeneration": true` in `checks.json`. Step 5 reads that mark.
- A part with a failure that has no fix is also marked `needsRegeneration`. The fox body is one: `edge-touch` measures 285 px on sheet 1 and 606 px on sheet 2, because it runs off the bottom of the sheet. A pixel operation cannot recover missing art.
- Behaviour for the fox body: keep `edge-touch` as a real failure and regenerate the part in step 5. Do not exempt it. The repository owner confirmed this: edge-touch on the body stays a real failure, and the body is redrawn in step 5.
- `hair_front` placeholder: out of scope. Missing parts are a step 5 case.
- Thin vertical ticks above the lip line (fox-parts-v3) are not a part defect and have no entry in the table. Iki's closed-mouth redraw of `lip_upper` draws them in `preview.png` and in the rig's rest pose. They are absent from `mouth_keyed`, `mouth_interior` and every layer PNG. No pixel fix on a part removes them (binarising the alpha of `mouth_keyed` leaves them unchanged). The check is at composition level: `parts check-composed <layers-dir>`, rule `lip-ticks` (see [M1-part-checks.md](M1-part-checks.md)). The remedy is a narrower `layout.mouth_inner.w`: measured on fox-parts-v3, w 200 gives 0 %, w 230 gives 1.7 %, w 256 gives 2.7 %, w 280 gives 4.3 %, w 320 gives 7.2 %. The limit is 1 %.
- Chin V (round 7, fox-parts-v3). In every pose with a closed or half open mouth an orange wedge sits on the cream chin under the lower lip shade. Cause: `face.png` has an orange V (the fur of the cheeks and nose bridge) that reaches y 748, 62 px below the bottom of `lip_upper` (y 686), into the cream muzzle (canvas x 469 to 630 at y 688, x 536 to 562 at y 748). At rest the dark `mouth_inner` (rows 675 to 753) covers it. When the mouth closes, Iki moves `mouth_inner`, `mouth_tongue` and `lip_lower` up and the V shows. Layer scan (columns 450 to 650, rows 700 to 820): only `face` has orange pixels (3691 px, rows 700 to 748). `mouth_inner`, `lip_lower`, `lip_upper`, `mouth_tongue` have none. The crop of `mouth_keyed.png` has no orange either. The V is part art and a placement problem: the art does not know where the mouth goes. Crops: `lab/chars/fox-parts-v3/diagnosis/face-chin-x4.png`, `mouth_keyed-x4.png`, `chin-before-after-rest-x6.png`, `chin-before-after-blink-x6.png`.
  - Fix: `parts fix-chin <parts-dir> <layout.json>` (`packages/parts/src/chin-fix.ts`, `fillChinV`). It runs after `parts place`, because the rows depend on where the mouth is placed. Every orange pixel of `face.png` (red minus blue of `CHIN_ORANGE_MIN`, 50, chosen) inside the mouth_inner columns, below the lowest point of the mouth_keyed outline top (y 686.5) and above the mouth bottom (y 785) takes the mean of the nearest non-orange pixel to its left and right in the row. The orange above the lip line stays. fox-parts-v3: 2091 px painted cream.
  - Rule: composition-level rule `chin-v` of `parts check-composed` (see [M1-part-checks.md](M1-part-checks.md)), limit `CHIN_V_MAX_PIXELS` (10 px, chosen). Measured: 5227 px before, 0 after. Trigger row: `chin-v` fails, then run `parts fix-chin` and compose again.
  - Not fixable by a pixel fix: a face plate drawn with the V at a different size. If a redrawn face has no orange V under the mouth, the fix changes 0 px. A Gemini redraw prompt for `face` must ask: "the muzzle and chin are one cream area under the mouth line, with no orange wedge or V point below the mouth".
  - Rows 687 to 691 (one lip line height) are skipped by the check because Iki's resampling blurs the orange to cream edge there.
- Teeth strip (round 8, fox-parts-v3). At MouthOpen 0.31 (Rhubarb shape F, the 1 s frame of the clip) the whole opening is one flat white band. Cause: Iki cuts `mouth_teeth` from the light band at the top of `mouth_interior.png` (34 of 113 rows, 147x23 px in the rig, clipped to `mouth_inner`) and gives it keyforms at MouthOpenY 0 and 1 only. At 0.31 it shows at 17.8 model px of an 18.3 px band, so no dark interior is visible. At MouthOpenY 0 no teeth show (0 white px). The rig is Iki output and is not changed here.
  - Fix: `parts fix-teeth <parts-dir>` (`packages/parts/src/teeth-fix.ts`, `limitTeeth` in `mouth-fixes.ts`). It cuts the light band of `mouth_interior.png` to `TEETH_MAX_HEIGHT` of the part width (0.07, chosen; 18 of 260 rows on fox-parts-v3). Pixels from the cut down to the first dark pixel (luminance under `TEETH_DARK_MAX`, 110, chosen) of each column take one colour, the mean of those dark pixels. One colour avoids vertical streaks that per column colours made in the teeth layer. A band at or under the limit is not changed, so a second run changes 0 px. fox-parts-v3: 1887 px painted dark.
  - Measured with forced parameters (white = r, g, b over 235 in the mouth crop): open 0 gives 0 white px before and after; open 0.31 gives 26021 before and 11848 after; open 1 gives 29205 before and 13576 after. Dark interior shows under the teeth at 0.31 and 1. Image: `docs/pr-screenshots/fox-round8/teeth-before-after.png`.
- Tuft base (round 8, fox-parts-v3). The pointed strand base of `hair_front.png` leaves 6 to 48 px of background between the tuft and the head outline (see [M1-placement.md](M1-placement.md), "Tuft join").
  - Fix: `parts fix-tuft <parts-dir> <layout.json>` (`packages/parts/src/tuft-fix.ts`, `fillTuftBase`, `tuftFloor`, `crownRows`). Each column is filled from its first opaque row down to a floor: the crown of `face.png` in that column plus `HAIR_FRONT_OVERLAP` (4 px), through the layout transform. The side edges rise `TUFT_EDGE_SLOPE` rows per column from the outermost columns (2, chosen), `TUFT_TURN_MARGIN` (4 rows, chosen) is added to columns that end above the centre column, and the fill stops 3 rows above the bottom of the image so `measure_layers` sees no opaque bottom edge. Painted pixels within `TUFT_OUTLINE_RADIUS` (2.5 px, chosen) of a transparent pixel get the outline colour sampled from the part. The centre column does not change, so `baseY` and the layout stay. A second run changes 0 px. fox-parts-v3: 1784 px painted.
- Out of scope: regenerating parts, placement other than the tuft and chin above, any fix not in the table.

## Acceptance criteria

1. On sheet 1 (`assets/image_2d6cf6ec.jpg`), `parts detect` without `--trim-mouth-flicks` then `parts fix` reports `mouth-corners` at 11.1 % before the fix and passes it after. `fixes.json` has one entry for `mouth_keyed` with `fix` `trim-mouth-flicks`. Measured: 11.1 % before, 4.9 % after.
2. On sheet 1, `mouth_interior` fails `interior-no-outline` before the fix. After the fix it passes `interior-no-outline` and `edge-touch` (0 px). The fill no longer reaches the crop edge. This closes the 201 px defect.
3. On sheet 2 (`assets/image_fa0f2925.jpg`), `parts fix` changes no pixel of any part except through despill, and `fixes.json` lists no `trim-mouth-flicks` or `clean-mouth-interior` entry. Sheet 2's `mouth_interior` has a darker red rim but no black outline. It passes `interior-no-outline` without any fix. Measured: 0.1 %.
4. Despill changes only pixels within 3 px of the part edge. A test runs despill on a part with magenta pixels in its edge band and checks that every pixel more than 3 px from the edge is identical before and after. A separate test checks that `mouth_interior` is byte-identical before and after despill, tongue pixels included.
5. On both sheets, the fox body has `needsRegeneration: true` and the `edge-touch` failure is still listed with its measured pixels (285 on sheet 1, 606 on sheet 2).
6. A part that passes all rules is byte-identical before and after `parts fix`, apart from despill on parts with edge magenta.
7. `parts fix` exits 0 when no part has `needsRegeneration`, 1 when any has, 2 on bad usage. `checks.json` and `fixes.json` are written in every case.
8. Fix constants (`FLICK_W`, despill band 3 px) are named constants in `packages/parts/src`, not inline numbers.
9. `trimFlicks` scales the four `FLICK_` sizes by the larger of the sheet scale and the full opaque width over `FLICK_REF_WIDTH` (275). The width is read before `dropSpecks`, which must run after the trim to clean its leftovers. On the redrawn mouth the width is 597 px before and after `dropSpecks`, so the factor is 597 / 275 = 2.17. A synthetic test checks the strip at widths 275 (14 px), 550 (28 px), 597 (30 px) and a narrow mouth at scale 2 (28 px).
10. Unit tests cover criteria 1-7 and run in under 30 seconds with `npm test` in `packages/parts`.
11. `limitTeeth` cuts a synthetic band to `TEETH_MAX_HEIGHT` of the width, paints the rows under the cut dark, and changes 0 px on a second run. A test reads the committed `lab/chars/fox-parts-v3/parts/mouth_interior.png` and fails if its light band is taller than the limit.
12. `fillTuftBase` fills to the floor, keeps the centre column and the edge columns, slants the sides, fills pockets, draws the outline colour on new edges only, and changes 0 px on a second run. `tuftFloor` puts the floor 4 px under the crown and caps it. A test reads the committed `lab/chars/fox-parts-v3/parts/hair_front.png` and fails if an inner column ends above the crown floor, a side steps more than 3 rows per column, the centre column row is not 111, or the new bottom edge is not dark.
