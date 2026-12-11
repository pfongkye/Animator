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
| `minArea` | 40 | Smallest component kept, in px. |
| `mergeGap` | 20 | Largest pixel gap for a merge. |
| `mergeMaxAreaRatio` | 0.25 | Largest area share of a merged piece. |
| `background` | border median | Background RGB. |
| `trimMouthFlicks` | false | Hand-cut fix 1 of the sheet-1 script. |
| `cleanMouthInterior` | false | Hand-cut fixes 2 to 4 of the sheet-1 script. |

The sheet-1 script applies both fixes. The IoU test for sheet 1 turns them on. Without them the sheet-1 `mouth_keyed` IoU is 0.82 and `mouth_interior` is 0.87.

## Test

`npm test` runs vitest in about 3 s. `npx tsc --noEmit` type-checks.
