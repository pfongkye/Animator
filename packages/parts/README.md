# @iki/parts

Finds the parts on a magenta-keyed parts sheet and cuts one transparent PNG per part.

## Use

```
npm install
npx parts detect ../../assets/image_2d6cf6ec.jpg /tmp/out
```

Writes `parts.json` and `<id>.png` to the out dir. Prints one line per part: `id label confidence x,y,width,height`.
A blank sheet writes `[]` and exits 0. Missing arguments exit 2. Read errors exit 1.

```ts
import { detectParts, detectPartsWithCrops, writeResult } from './src/index.js';
const parts = await detectParts('sheet.jpg'); // [{ id, bbox: { x, y, width, height }, label, confidence }]
```

## Method

1. Background color is the per-channel median of the 1 px image border.
2. Alpha is `clamp((distance to background - 60) / 140)`. Pixels with alpha 0.5 or more form the mask.
3. 8-connected components under `minArea` (40 px) are dropped.
4. A component joins a bigger one when it has at most 25% of its area and a pixel within `mergeGap` (20 px). This joins the lower-lip arc to `mouth_keyed`.
5. Each part gets a label from position-independent features: area, aspect, fill ratio, mean color, shares of white, green and dark pixels. No x, y or edge-contact feature is used, so moving a part does not change its label.
6. The crop keeps alpha, unmixes the background from edge pixels, and removes residual magenta within 3 px of the background. Crops have a 2 px pad. `mouth_interior` skips despill.

## Labels

`labels.ts` lists them: `face`, `hair_front`, `eyewhite`, `iris`, `brow`, `nose`, `mouth_keyed`, `mouth_interior`, `body`, `unknown`.
They match the names in `lab/chars/fox-parts*/cut-parts.mjs`. The spec names (`head`, `eye`, `ear`, `arm`, `leg`, `tail`) are aliases in `LABEL_ALIASES`. The detector never returns an alias.

A shape that matches no rule gets `unknown` with confidence under 0.5. It is never dropped. On sheet 2 the closed-mouth reference line is returned this way.

## Options

| Option | Default | Effect |
| --- | --- | --- |
| `scale` | `sqrt(width * height) / 1024` | Multiplies every px size below, the mouth-cleanup constants and the classifier sizes. Set it by hand when the parts are not drawn at the sheet's scale. |
| `minArea` | 40 at scale 1 | Smallest component kept, in px. |
| `mergeGap` | 20 at scale 1 | Largest pixel gap for a merge. |
| `mergeMaxAreaRatio` | 0.25 | Largest area share of a merged piece. |
| `background` | border median | Background RGB. |
| `trimMouthFlicks` | false | Hand-cut fix 1 of the sheet-1 script. |
| `cleanMouthInterior` | false | Hand-cut fixes 2 to 4 of the sheet-1 script. |

The sheet-1 script applies both fixes. The IoU test for sheet 1 turns them on. Without them the sheet-1 `mouth_keyed` IoU is 0.82 and `mouth_interior` is 0.87.

CLI flags `--trim-mouth-flicks` and `--clean-mouth-interior` set the two mouth options.

## Sheet size

The size rules in `src/classify.ts` and the px constants in `src/detect.ts` are defined for a 1024x1024 sheet. Features are divided by `scale` before the rules run, so a sheet resampled to 512 or 1536 px gives the same labels. The test `sheet resolution` checks both sizes on both sheets. The scale comes from the sheet size, not from the character size.

## Checks

```
npx parts check <parts-dir>
```

`<parts-dir>` is the output of `parts detect`. Writes `checks.json` to it: one entry per part with `id`, `label`, `passed` and `failures` (`{rule, message, measured, limit}`). Prints one line per part or failure. Exits 0 when all parts pass, 1 when any fails, 2 on bad arguments. `checks.json` is written in both cases.

```ts
import { checkPart, DEFAULT_RULES } from './src/index.js';
checkPart({ id, label, rgba, width, height, eyewhite }, DEFAULT_RULES); // { id, label, passed, failures }
```

Message form: `mouth_keyed: mouth-green-flat: 52 per channel measured, limit 24`. All limits and the labels each rule applies to are in `src/rules.ts`.

| Rule | Applies to | Test | Limit |
| --- | --- | --- | --- |
| `outline-closed` | face, iris, brow, nose, mouth_keyed | Outline pixels are opaque with luminance under 90. Flood fill from the transparent border pixels crosses transparent and fill pixels. Counts the core pixels of the largest fill region it reaches. Core pixels are 5 px or more from a non-fill pixel. | 0 pixels |
| `mouth-green-flat` | mouth_keyed | Largest per-channel difference from #00FF00 over the core pixels. | 24 |
| `mouth-corners` | mouth_keyed | Opaque pixels left of the fill's leftmost pixel or right of its rightmost, as a share of the fill width. The fill is the largest non-outline region, so the outline end is inside the allowance. | 5 % |
| `edge-touch` | every label | Opaque pixels (alpha 128 or more) on the crop edge. Detect crops carry a 2 px pad, so a hit means the part runs off the sheet. | 0 pixels |
| `interior-no-outline` | mouth_interior | Opaque pixels within 3 px of a transparent pixel or the crop edge (the edge band). Share of them with luminance under 60 (chosen). Measured: sheet 1 73.1 % (22.3 % after `parts fix`), sheet 2 0.1 %. | 40 % (chosen) |
| `iris-centred` | iris | Alpha-weighted centroids of the iris and eyewhite crops, each taken from its crop centre, then compared. The distance is a share of the eyewhite width. `checkDir` pairs the k-th iris with the k-th eyewhite. An iris with no eyewhite is not checked. | 10 % |

Choices the spec left open:
- `mouth-*` rules apply to `mouth_keyed`, which holds the green fill. `mouth_interior` is the cavity, teeth and tongue and is not green.
- `eyewhite` is not in `outline-closed`: its lid line ends in a light tip at the tear duct.
- Iris and eyewhite are separate crops, so the common frame is the crop centre. The composer anchors layers the same way.
- On the fox, `body` fails `edge-touch` on both sheets (285 px on sheet 1, 606 px on sheet 2) because the body runs off the bottom of the sheet. Round 5 lists this as a part to regenerate.
- Sheet 1 `mouth_keyed` fails `mouth-corners` (11.1 %) because of the hook flicks. It passes when detected with `--trim-mouth-flicks`.
- Sheet 1 `mouth_interior` fails `interior-no-outline` (73.1 %) because of its leftover outline. It passes when detected with `--clean-mouth-interior`.

## Fixes

```
npx parts fix <parts-dir>
```

`<parts-dir>` is the output of `parts detect`. `parts fix` changes the PNGs in place:

1. Runs the checks.
2. Applies a fix to a part only for a failure in this table. `src/fix.ts` holds it as `FIX_TABLE`.

| Rule | Label | Fix |
| --- | --- | --- |
| `mouth-corners` | mouth_keyed | `trim-mouth-flicks`: clears a `FLICK_W` (14 px) strip at each mouth end, then drops pieces under 15 px. The four `FLICK_` sizes are multiplied by max(sheet scale, opaque width / `FLICK_REF_WIDTH` (275 px)). Redrawn fox mouth: 9.6 -> 3.6 %. |
| `interior-no-outline` | mouth_interior | `clean-mouth-interior`: erodes 7 px, regrows the colours, fills the bbox, copies 14 rows above the top. |

3. Despills every part except `mouth_interior`: within `EDGE_BAND` (3 px) of the part edge, where min(R, B) > G, R and B drop by the difference. Pixels further in are never changed. It needs no failure.
4. Runs the checks again and writes `checks.json` with `needsRegeneration` on every entry (true when the part still fails). Writes `fixes.json`: one entry per applied fix with `id`, `fix`, `rule`, `before` and `after`. Rewrites `parts.json` when a fix moved a crop.

Exits 0 when no part has `needsRegeneration`, 1 when any has, 2 on bad arguments. `checks.json` and `fixes.json` are written on exit 0 and on exit 1.

Measured on the fox, after `parts detect` without flags:
- Sheet 1: `mouth_keyed` `mouth-corners` 11.1 -> 4.9. `mouth_interior` `interior-no-outline` 73.1 -> 22.3, `edge-touch` 0. `body` keeps `edge-touch` 285 and gets `needsRegeneration`.
- Sheet 2: no fix runs and no PNG changes. `body` keeps `edge-touch` 606 and gets `needsRegeneration`.

The fixes and their constants are in `src/mouth-fixes.ts`. `parts detect --trim-mouth-flicks --clean-mouth-interior` uses the same code.

```ts
import { fixPart, despill, fixDir } from './src/index.js';
fixPart(part, failures); // { image, dx, dy, fixes }
```

## Test

`npm test` runs vitest in about 5 s. `npx tsc --noEmit` type-checks.

## Check composed

```
npx parts check-composed <layers-dir>
```

Reads `lip_upper.png`, `preview.png` and `nose.png` (when present) from the output of Iki `compose_layers_from_parts`. Rule `lip-ticks`: thin vertical ticks above the lip line, drawn by Iki's closed-mouth redraw. Prints the measure and the limit (1 %, chosen) on pass and on fail. Rule `chin-v` (when `face.png`, `lip_upper.png` and `lip_lower.png` exist): orange face pixels under the upper lip line, limit 10 px (chosen). Exit 1 when either rule fails. Exit 0: under the limit. Exit 1: over it, a file is missing, `lip_upper.png` is empty, or `preview.png` has another size than `lip_upper.png`. Exit 2: bad usage.

## Fix chin

```
npx parts redraw <parts-dir> --reference <sheet> [--offline] [--max-calls 6] [--attempts 2]   # redraws each needsRegeneration part (specs/M1-redraw.md); spends Gemini calls unless --offline; writes redraws.json
npx parts fix-lower-lip <parts-dir>   # joins a lower lip that floats under the mouth outline, painted the muzzle colour of face.png
npx parts fix-chin <parts-dir> <layout.json>
```

Run after `parts place`. Paints the orange V of `face.png` under the lip line cream (rule `chin-v`, see specs/M1-part-fixes.md) and rewrites `face.png`. Prints the number of pixels changed. A second run changes 0 px. Exit 1 on a missing file or layout role, 2 on bad usage.

## Place

```
npx parts place <parts-dir> <landmarks.json> <out-layout.json> [--full-body]
```

Reads the folder of `parts detect` and a landmarks file in the format of `lab/chars/fox/landmarks.json`. Writes `{ "layout": {...}, "warnings": [...] }`. `layout` is the `layout` argument of Iki's `compose_layers_from_parts`: per role `{src, cx, cy, w}` in canvas px (canvas 1100x1100). `warnings` is a list of `{role, message}`.

Exit 0: no warning. Exit 1: any warning (`layout.json` is still written). Exit 2: bad usage.

Rules (specs/M1-placement.md):

- Each part takes the centre and width of its landmark box. `face` uses the skull polygon. Irises use the iris ellipse (`w` = 2 rx). `lash_L` and `lash_R` copy `eye_L` and `eye_R`, because Iki refuses a different frame.
- `mouth_inner` uses `mouth_keyed.png`: width 0.85 times the box width (`MOUTH_WIDTH_SCALE`, chosen: largest width under the `lip-ticks` limit on the fox), part top at the box top. `nose` keeps the box width and its part bottom (the end of its vertical line) is on the middle of the mouth lip line at the centre column. `MOUTH_WIDTH_SCALE` 0.85 and the green thresholds of the lip line search (g above 200, 100 above r and b) are fitted to the fox mouth and apply to every character. Check `lip-ticks` after composing another character and pass `boxCentred` to opt out. Without a lip line in the mouth part, the nose is centred on its box and a warning is written. The API option `boxCentred` restores box centres and full width (rounds 4 and 5).
- `body` width is head width / 0.7 (`HEAD_TO_BODY_RATIO`, chosen). Waist-up body: bottom at the canvas bottom. `neckTop` gives the neck line: `NECK_OVERLAP` (30 px, from the reference: skull bottom 785 minus `neckTopY` 755) above the placed chin, and at most `NECK_SIDE_OVERLAP` (4 px) above the face bottom over the body's top row, so a flat body top wider than the chin stays hidden; never above `neckTopY`. A body whose top is below it gets a warning. `packages/animate` cuts the body to start there. `--full-body`: the part keeps its height and its top is at `neckTopY`.
- `hair_front` has width 0.2 of the head width (`HAIR_FRONT_HEAD_RATIO`, chosen: 127 for the fox, round 5 hand value 130). Its base (last opaque row of the centre column) is 4 px (`HAIR_FRONT_OVERLAP`, chosen) under the first opaque row of the centre column of `face.png`, so the tuft sits on the head plate. Without those rows, or with `boxCentred`, the width shrinks (aspect kept) until the top is at the skull top.
- A missing landmark or part file gives a warning and no entry for that role.

```ts
import { computeLayout, readPartSizes } from './src/index.js';
const { layout, warnings } = computeLayout(await readPartSizes('parts/'), landmarks);
```

