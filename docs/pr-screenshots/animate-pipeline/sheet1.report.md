# Animate report: assets/image_2d6cf6ec.jpg

Result: video written to `out/sheet1.mp4` (4.2 s, 474976 bytes).

## Inputs

- Line: "Hello, I'm the fox. This is my first animation."
- Voice: af_heart
- Landmarks: `lab/chars/fox/landmarks.json` (default: the fox landmarks, so every part is placed with the fox proportions)

## Known problems: 6

| Source | Part | Rule | Problem |
|---|---|---|---|
| part-check | body | edge-touch | body: edge-touch: 285 opaque pixels on the image edge measured, limit 0 (needs a new drawing) |
| placement | body |  | body cut from 332x294 to 332x176 px: it was taller than the rig accepts |
| placement | hair_front |  | no part hair_front.png |
| layers | mouth_inner |  | mouth_inner: 14% of the opening is transparent inside the interior's own span (over 5%) — the face shows through it. Regenerate mouth_interior.png as one solid cavity. Billed. |
| layers | hair_back |  | hair_back: missing — without it the silhouette is flat behind the face. |
| composed | lip-ticks | lip-ticks | preview: lip-ticks: 5 % of lip line columns measured, limit 1 |

## Steps

| Step | Result | Seconds | Note |
|---|---|---|---|
| detect parts | ok | 0.4 | 8 parts, sheet 1024x1024 |
| check and fix parts | problem | 0.1 | 0 fixes applied, 1 parts still fail |
| limit body height | problem | 0.0 | 332x294 to 332x176 |
| place parts | problem | 0.0 | 13 roles, empty hair_front added |
| fix chin, teeth, tuft | ok | 0.0 | chin 1058 px, teeth 3646 px, tuft skipped, no hair_front |
| compose layers | ok | 1.4 | 20 files |
| measure layers and composed checks | problem | 0.7 |  |
| rig and validate | ok | 2.4 | 18 layers |
| speak the line | ok | 1.7 | 3.14 s of speech |
| mouth cues | ok | 3.6 |  |
| render video | ok | 9.0 | 4.2 s, 474976 bytes |
