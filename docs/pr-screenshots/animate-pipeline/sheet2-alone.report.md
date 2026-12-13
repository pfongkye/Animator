# Animate report: assets/image_fa0f2925.jpg

Result: stopped at **compose layers**. No video. INVALID: mouth_keyed.png: the outline is not closed round the opening (the key reached the outside, or the line is broken or too thin at this size) — regenerate with ONE closed, bolder outline

## Inputs

- Line: "Hello, I'm the fox. This is my first animation."
- Voice: af_heart
- Landmarks: `lab/chars/fox/landmarks.json` (default: the fox landmarks, so every part is placed with the fox proportions)

## Known problems: 3

| Source | Part | Rule | Problem |
|---|---|---|---|
| part-check | mouth_keyed | outline-closed | mouth_keyed: outline-closed: 15604 inner pixels reached from outside measured, limit 0 (needs a new drawing) |
| part-check | body | edge-touch | body: edge-touch: 606 opaque pixels on the image edge measured, limit 0 (needs a new drawing) |
| placement | nose |  | mouth_keyed.png has no lip line in its centre column: nose is centred on its box |

## Steps

| Step | Result | Seconds | Note |
|---|---|---|---|
| detect parts | ok | 0.6 | 10 parts, sheet 1024x1024 |
| check and fix parts | problem | 0.1 | 0 fixes applied, 2 parts still fail |
| limit body height | ok | 0.0 | body kept |
| place parts | problem | 0.0 | 14 roles |
| fix chin, teeth, tuft | ok | 0.0 | chin 1560 px, teeth 4870 px, tuft 3107 px |
| compose layers | failed | 0.6 | INVALID: mouth_keyed.png: the outline is not closed round the opening (the key reached the outside, or the line is broken or too thin at this size) — regenerate with ONE closed, bolder outline |
