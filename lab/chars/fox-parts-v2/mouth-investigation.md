# Mouth: lip_lower "green left" at landmark width 256

Run from /projects/sandbox/animation-lab with Iki `compose_layers_from_parts` and `measure_layers`. Layout is `layout.json` (with the iris change), only `mouth_inner.w` varies. cx 550, cy 699. Parts: `parts/mouth_keyed.png` (268x160) and `parts/mouth_interior.png` (260x113). Crops of each composed mouth: `mouth-widths/wNNN.png` (300x180 around the mouth, from `preview.png`), all ten in `mouth-widths/grid.png`.

## Widths tried

| mouth_inner w | scale (w / 268) | opening px | lip_lower green left |
|---|---|---|---|
| 73 | 0.27 | 70 | no |
| 100 | 0.37 | 96 | no |
| 128 | 0.48 | 122 | no |
| 160 | 0.60 | 152 | no |
| 168 | 0.63 | 159 | no |
| 176 | 0.66 | 166 | yes |
| 184 | 0.69 | 174 | yes |
| 192 | 0.72 | 182 | yes |
| 224 | 0.84 | 212 | yes |
| 256 | 0.96 | 242 | yes |

The only check that changes with width is lip_lower green left. hair_back missing appears at every width (as in round 5). The threshold lies between 168 and 176.

## Evidence

- Count of lip_lower pixels with green excess above 16 at their alpha (the edge test of measure_layers): 1 at w 160, 12 at w 192, 46 at w 256. No opaque green pixel at any width. The leftover is anti-aliased green on the opening edge. It grows with scale: the keyed edge is sharp at 0.96 and blurred away at 0.27.
- Splitting is not the cause. lip_lower is 86x33 at w 128 and 236x120 at w 256, proportional to the part. At w 160 its bbox is 126x71 with its mass centre 8 px right of its bbox centre, which is a wider, off-centre shape than the proportional lip at w 128. This is not traced to the cream patch.
- `mouth_keyed.png` breaks the Iki rules (SKILL.md, `mouth_keyed.png` prompt): the crops at w 192 and up show ticks and hooks past both corners of the upper line, and the lower lip is a cream patch with a soft lower edge. Iki says to draw "NO flick, hook, tick or fork at, past or below the corners". The remedy Iki names is to regenerate `mouth_keyed.png` with the green only inside the opening. That is billed.
- The landmark mouth box (422,662 to 678,736, 256 px) is the closed smile of `assets/image_7fb3a3ac.jpg` with its corner hooks. The opening in the part is narrower than the part: 242 of 256 px at w 256.
- Round 5 used the Iki default (opening 73 px, scale 0.27). Round 4 used w 100. Both are in the clean range.

## Cause

Width, through scale. At scale 0.66 and above, the anti-aliased green edge of `mouth_keyed.png` survives on lip_lower. Below 0.63 it does not. The landmark rule (w = box width 256) puts the part at scale 0.96.

## Options (not applied: each changes the placement rule the user must judge)

A. Cap `mouth_inner.w` at 168 px. Largest clean width tried. Mouth width is then 26.4 % of head width, not 40.3 %. Criterion 3 (mouth 40.3 % within 2 points) changes. Free, no regeneration. The cap is a chosen value, measured only for this part.
B. Regenerate `mouth_keyed.png` per SKILL.md (no corner hooks, green only inside the opening, lower lip as a shade), then keep w 256. Billed. Keeps criterion 3. The result needs another measure run. Not verified.
C. Keep w 256 and accept one new measure_layers warning. Criterion 7 stays failed.

## Recommendation

Option B for the character. Option A as the interim rule if the user wants criterion 7 to pass now: set `mouth_inner.w = min(landmark box width, 168)`, reword criteria 2, 3 and 7, and regenerate the layouts.

## Update: redrawn mouth (fox-parts-v3)

The redrawn `assets/image_44c08d26.png` at w 256 gives no lip_lower green left (edge-green pixels 46 -> 0). Option B worked. Criterion 7 of specs/M1-placement.md is met for the fox. Numbers and crops: lab/chars/fox-parts-v3/.
