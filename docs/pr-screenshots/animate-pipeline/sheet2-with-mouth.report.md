# Animate report: assets/image_fa0f2925.jpg

Result: video written to `out/sheet2-with-mouth.mp4` (4.2 s, 536383 bytes).

## Inputs

- Line: "Hello, I'm the fox. This is my first animation."
- Voice: af_heart
- Landmarks: `lab/chars/fox/landmarks.json` (default: the fox landmarks, so every part is placed with the fox proportions)
- Mouth taken from: `assets/image_44c08d26.png`

## Known problems: 1

| Source | Part | Rule | Problem |
|---|---|---|---|
| part-check | body | edge-touch | body: edge-touch: 606 opaque pixels on the image edge measured, limit 0 (needs a new drawing) |

## Steps

| Step | Result | Seconds | Note |
|---|---|---|---|
| detect parts | ok | 0.6 | 10 parts, sheet 1024x1024 |
| take mouth from mouth sheet | ok | 0.2 | assets/image_44c08d26.png |
| check and fix parts | problem | 0.1 | 0 fixes applied, 1 parts still fail |
| limit body height | ok | 0.0 | body kept |
| place parts | ok | 0.0 | 14 roles |
| fix chin, teeth, tuft | ok | 0.0 | chin 2091 px, teeth 4870 px, tuft 3107 px |
| compose layers | ok | 1.6 | 21 files |
| measure layers and composed checks | ok | 0.7 |  |
| rig and validate | ok | 2.2 | 20 layers |
| speak the line | ok | 1.8 | 3.14 s of speech |
| mouth cues | ok | 3.6 |  |
| render video | ok | 10.8 | 4.2 s, 536383 bytes |
