# Building-block findings (December 2026)

Method: install or build each tool in the sandbox, drive it headlessly, render a short clip.
Sandbox: 8 CPU, no GPU, software WebGL (SwiftShader). Numbers below are from this machine.

## Tested (clips rendered)

| Block | What was run | Result |
|---|---|---|
| Bone 2D (MIT, 90 stars, created 2026-11-16) | Built editor, exported "Web game" zip (kit.json + bone2d.js, 305 KB), stepped the player at fixed 30 fps in headless Chromium | `clips/bone2d-fox.mp4`: fox walks, then waves. 180 frames in ~6.4 s. |
| Iki (MIT, 63 stars, created 2026-06-04, 3 contributors, releases several times a week) | Bundled `@ikijs/engine` from npm, loaded sample `mint.iki`, overrode `requestAnimationFrame` to step time, drove mouth from Rhubarb cues, expressions and motions by name | `clips/iki-talking.mp4`: wave, smile, blink, talking, nod, laugh, camera push-in, with voice. 198 frames in 11 s. |
| Kokoro TTS via kokoro-onnx (Apache-2.0) | CPU only, voice `af_heart` | 5.76 s of speech in 1.77 s. 54 voices. Model files come from GitHub releases (Hugging Face is blocked in this sandbox). |
| Rhubarb Lip Sync 1.14.0 (MIT) | Linux release binary on the Kokoro WAV | 38 mouth cues (A-H, X) in 6.4 s, about real time. |
| FFmpeg 9.0 (static build via imageio-ffmpeg) | Muxing frames + audio, background compositing | Works. |
| Headless Chromium (`@sparticuz/chromium`) + Playwright | WebGL2 frame capture | Works. The Playwright CDN is blocked, so the browser comes from npm. |

## Not tested (data from repo metadata only)

| Block | License | Stars | Note |
|---|---|---|---|
| Rigby2D (jaisurya-dev-art/rigby2d) | Apache-2.0 / MIT | 482 | Created 2026-10-13, 7 contributors. Lists PSD auto-rig, lip-sync, video render, MCP server, many runtimes. Public beta. Needs a trial. |
| Inochi2D | BSD-2-Clause | 1,901 | Older (2020), Live2D-style puppets. |
| Revideo | MIT | 4,267 | Last push 2026-07. |
| Motion Canvas | MIT | 20,815 | Last push 2026-07, last stable 3.17.2 (Dec 2024). |
| Remotion | Custom (not OSI) | 78,226 | Free for individuals and teams up to 3 people, paid above. |
| Synfig | GPL-3.0 | 2,512 | Desktop GUI tool, hard to automate. |
| OpenToonz | Custom/BSD-like | 8,454 | Desktop GUI tool, frame-by-frame. |
| Piper TTS (rhasspy) | MIT | 11,348 | Repository archived. |

## Observed limits

- Bone 2D's editor is a professional rigging tool (hierarchy, dopesheet, weights). It is not novice-friendly. The runtime is the useful part.
- Bone 2D demo fox: walk cycle has one visible leg pose quirk, so rig quality depends on the art and rig.
- Iki sample models are anime-style, front-facing, with a fixed set of standard parameters. Good for talking scenes, not for walking across a scene.
- Character creation by AI in Iki needs Claude Code or Codex plus a paid image tool (15-20 images per character). Not run here.
- Both projects are weeks to months old, with 1-3 main contributors.
- The 15-minute render estimate: Bone 2D clip ran about 28 fps, so 27,000 frames take about 16 minutes on 8 CPUs. Iki ran about 18 fps.

---

# Round 2: Rigby2D and auto-rigging a new character (2026-12-11)

Test character: "Pip", a flat vector figure I drew as SVG and split into 17 same-size transparent PNG layers
(`chars/pip/layers/`, generator `chars/pip/make-layers.mjs`). It is crude on purpose. It is NOT AI-generated art.

## Rigby2D (jaisurya-dev-art/rigby2d, v0.6.2)

Real repo: 482 stars, Apache-2.0 / MIT, created 2026-10-13, 7 contributors, pushed daily. (The earlier clone was a 0-star mirror.)

| Step | Result |
|---|---|
| `rigby autorig pip.psd` | PSD built with ag-psd from the PNG layers. All 17 layers identified by name. 25 bones, 4 IK constraints, no warnings. `validate` passes. |
| `rigby call retarget_animation` (NILA idle + wave -> Pip) | Worked in world mode. Unmatched bones (neck, braids, hands, feet) are skipped and listed. |
| `rigby call batch_edit` (34 operations) | Added a 1 s "march" animation (IK foot/hand targets + root bob + head tilt) from a JSON file. This is the route an AI agent would use to animate. |
| Export + render | `rigby export` wrote JSON + atlas. Rendered through the repo's own WebGL renderer in headless Chromium: 240 frames in 13.4 s. Clip: `clips/pip-rigby.mp4`. |

Observed problems:
- `mouth` and `mouth_open` became two always-visible slots, so the open mouth shows all the time. Mouth swaps need the alternate-image naming (`mouth_A`, `mouth_O`, ...), which I did not use.
- Arms (rounded rectangles turned into weighted meshes) bend with visible lumps.
- `rigby render` needs the installed desktop app, a GPU and NVENC. Not usable here. I used the runtime directly instead.
- Lip-sync downloads a Whisper model from Hugging Face (blocked here). The docs say it can read a timing file from another tool (for example Rhubarb). Not tested.
- NILA, Rigbytron and the scene demo are under a demo license: evaluation and learning only, not for your own products.

## Iki auto-rig on Pip (no AI)

| Step | Result |
|---|---|
| `auto_rig_from_layers` via `@ikijs/mcp` (stdio) | 15 role-named layers (leg layers left out, Iki is bust/upper body). 19 parts, 200 KB `.iki`, no errors, turn and fold checks reported OK. |
| Render with the same stepping harness | `clips/pip-synthetic.mp4`: blink, smile, talking (open mouth), nod, tilt, camera push-in. |

Observed problems:
- The "laugh" expression closes the eyes. Pip has no lash or lid layers, so the closed eye is plain skin (no line). Expressive blinks need lash and lid layers in the art.
- Layer naming is strict (`eye_L`, `iris_L`, `mouth_open`, ...).
- `measure_layers` takes `layersDir`, not a layer list (my call was wrong). The rig itself worked without it.

## What could NOT be tested

- Iki's AI routes ("draw every part", "cut a picture"). They need Claude Code or Codex with the plugin and an image model (the README says the Codex image tool on a ChatGPT plan; 15-20 images per character).
- Any text-to-image service. The sandbox cannot reach Hugging Face or a free image API.
- Whether AI-drawn art separates into clean layers. That is the weak point for novices.

---

# Round 3: Iki "cut a finished picture" route on the user's fox (2026-12-11)

Source: `pfongkye/Animator/assets/image_7fb3a3ac.jpg` (1024x1024 JPEG, flat vector fox bust, white background).
Copy in `chars/fox/picture.jpg`. No image model was used; I did the landmark reading myself from zoomed grid views
(the work the plugin's AI agent does), with Iki's own tools: `view_illustration_grid`, `cut_layers_from_illustration`,
`auto_rig_from_layers`.

## Steps and outcome

1. Survey: picture passes the skill's rejection list (front-facing, flat backdrop, face 545 px wide on the 1100 px canvas,
   325 px below the chin vs 240 px eye-to-chin).
2. First cut: `CUT FAIL` on both eye boxes (clipped by 4-5 px). The tool printed the exact fix. After the fix, eyes,
   irises, brows, nose and mouth passed.
3. Second problem, not fixable with landmarks: the **whole fox (head, neck, chest) came out as one "face" layer and the
   `body` layer was empty.** Cause: the skin/hair split is by colour, and the fox's face, neck and chest share the same
   orange and cream. The face flood leaked through two ~37 px gaps in the jaw outline.
4. Workaround: I drew two short lines in the outline's own colour (RGB 107,39,13) across the gaps, in a copy
   (`chars/fox/picture-patched.png`, script `chars/fox/patch-jaw.mjs`). After that: `CUT pass`, face 277k px, body 183k px.
   This edits the user's picture slightly.
5. Black ear tips became `hair_back` (the "hair" colour class had to be given something). `hair_front` stayed empty and was left out.
6. `auto_rig_from_layers`: rigged without errors (680 KB `.iki`).

## Render results (`clips/fox-iki.mp4`, `clips/fox-iki-openmouth.mp4`)

Works: blink, gaze, head turn, nod, tilt, smile, laugh (eyes close to lash lines), ear tips follow the head, camera push-in.

Problems seen in the frames:
- Talking with the stretched closed mouth (`fox-iki.mp4`): the smile line stretches into a long U and a pale rectangle
  (the mouth box, which includes cream muzzle) shows around it. Looks wrong.
- With a hand-drawn open mouth added as `mouth_open.png` (`fox-iki-openmouth.mp4`): the open mouth looks right at full
  opening, but mid-opening frames show a washed-out grey mouth (the cross-fade of two layers). The proper fix is the
  tool's "lip set" route (keyed mouth + interior), which needs generated art.
- Thin ghost outlines beside the ears and cheeks on turns (the outline is cut into separate layers).
- No hair physics ("PHYSICS: no rigs"), since a fox has no hair layer.
- Non-human anatomy needs workarounds: ears ride the face plate, ear tips are forced into the hair class.

## Effort

About 15 tool calls of careful coordinate reading plus one failed cut and one picture edit. A novice could not do this by
hand; the plugin's agent would have to do it, and it would still hit the colour-class problem with animal art.

## Round 3b: the fox with a lip set (better mouth art)

I drew the two lip-set files by hand as SVG, following the prompt rules in Iki's `iki-character` skill (stand-in for
the image model): `chars/fox/parts/mouth_keyed.png` (open mouth, one closed outline, inside flat #00FF00, lower lip as
a soft shade) and `mouth_interior.png` (red-brown cavity, white teeth band, pink tongue). Script: `chars/fox/make-lipset.mjs`.

- Cut with `mouthKeyed` + `mouthInterior`: `CUT pass`. The tool wrote `mouth_inner`, `lip_upper`, `lip_lower`,
  `mouth_teeth`, `mouth_tongue`. Report: opening 222 px wide, 70 px tall under a 6 px line.
- Rig: no errors. Clip: `clips/fox-iki-lipset.mp4`. Close-ups: `chars/fox/mouth-lipset.png`.

Result compared with round 3:
- The mouth now opens and closes as one drawing: lips part over the cavity and tongue, and close to a single smile
  line. No pale rectangle, no grey half-open frames.
- Still visible: the closed mouth is a thinner, plainer smile than the original (the rig thins the line to 0.7 and the
  original's corner hooks are gone, because the prompt rules forbid marks past the corners). The short line from the
  nose to the mouth is gone too (it was inside the mouth box).
- Unchanged from round 3: thin ghost outlines beside the cheeks and ears on head turns, and scratchy lash marks inside
  the near eye at full turn.

## Round 4: fox rigged from a parts sheet (`assets/image_2d6cf6ec.jpg`)

What ran (details of the cut and rig are in `chars/fox-parts/`): `cut-parts.mjs` split the magenta-keyed sheet into
part PNGs; `compose_layers_from_parts`, `measure_layers`, `auto_rig_from_layers` and `validate_iki` ran with no
errors. Then `spikes/iki/render-fox-parts.mjs` (copy of `render-fox-lipset.mjs`, model `fox-parts.iki`) rendered
`clips/fox-parts-iki.mp4`, 6.6 s, 1280x720, 30 fps, H.264 with AAC audio delayed 500 ms. Same Kokoro line
(`kit-line.wav`) and Rhubarb cues (`dist/cues.json`) as round 3b; the page bundle was rebuilt with esbuild.

Tool lines:
- `validate_iki`: `OK`
- `auto_rig_from_layers`: `FOLDS: none over 757 poses`, physics `ok` for hairSway and hairTilt.
- `measure_layers`: warns that `mouth_inner` is 14% transparent inside the interior span (limit 5%, not fixed) and
  that `hair_back` is missing.
- `ffmpeg -i clip -f null -` decodes the whole clip without errors.

Compared with `clips/fox-iki-lipset.mp4` (frames at 0.2, 1.0, 3.0, 5.0 s):
- Better: the head is a single plate with proper ears, so ear shape, cheek fur and the nose are cleaner and more
  appealing than the first fox. The face is larger relative to the body. The nose and brows turn with the head.
- The mouth opens and closes with the cues, but the opening is small in the sampled frames. The wide-open (Rhubarb
  A/D) frames were not individually inspected.

Defects seen in the frames, and the part to regenerate in Gemini:
- Thin stray hook lines beside both cheeks and at the ear edges, visible at rest and worse on the head turn at 5 s
  (ghost outlines). They are fur tufts and outline fragments that the cut left outside the head silhouette. Regenerate
  the head plate (`face`) with a clean closed outline and no loose tufts or outline fragments past the cheeks.
- Mouth: the closed mouth is a thin smile line with no nose-to-mouth line (philtrum), and the corner hooks were
  trimmed. Regenerate the mouth set (`mouth_keyed`, `mouth_interior`) with a defined lip line, the philtrum drawn
  as part of the mouth, and no marks past the corners.
- Eyes: the iris sits toward the inner corner and looks sideways at rest, and the eye white shows a pale sliver on
  the far eye when turned (3 s). Regenerate `eyewhite` and `iris` as a pair with the iris centred and fully inside
  the white, with a margin all round.
- Brows: dark orange patches around the eyes come from the head plate shading and sit under the brow, so they do not
  follow brow movement. Regenerate the head plate without eye-socket shading, or supply it as a separate part.
- Neck/body seam: at 5 s the chin overlaps the chest with a visible orange wedge on the neck. Regenerate the body
  with a neck stub that extends higher behind the chin, with a flat top edge.

Manual fixes (all in `chars/fox-parts/cut-parts.mjs`): mouth flick trim, interior outline erosion, interior bbox
fill, 3 px magenta despill, a 16x8 `hair_front` placeholder, layout overrides for `body` and `mouth_inner`.

Not verified: wide-open mouth frames, blink and laugh expression frames, audio sync by ear (only decoded), any frame
other than the four sampled.

## Round 5: fox parts sheet v2 (`assets/image_fa0f2925.jpg`, converted to PNG)

Branch `feat/lab-fox-parts-sheet-v2`, based on `feat/lab-fox-parts-sheet` (round 4, open PR #2) plus the new asset
brought from origin/main. It is stacked on PR #2 and should merge after it.

PNG origin: the sheet was converted from the JPEG before any use. `chars/fox-parts-v2/convert-sheet.mjs` (sharp,
`removeAlpha`, PNG level 9) wrote `chars/fox-parts-v2/sheet.png`, 1024x1024. The raw pixel buffers of the PNG and
the decoded JPEG are equal (see `convert-output.txt`). The cut uses the PNG only. `assets/` is unmodified.

What ran (all in `chars/fox-parts-v2/`, run from the installed lab): `cut-parts.mjs` (copy of the round 4 script with
new search boxes) cut nine parts: `face`, `hair_front` (the forehead tuft), `eyewhite`, `iris`, `brow`, `nose`,
`mouth_keyed`, `mouth_interior`, `body`. The closed-mouth drawing at about x395-630 y615-680 is a style reference and
was not cut. Then `compose_layers_from_parts`, `measure_layers`, `auto_rig_from_layers`, `validate_iki`,
`render_poses`, and `spikes/iki/render-fox-parts-v2.mjs` (copy of the round 4 script, model `fox-parts-v2.iki`)
rendered `clips/fox-parts-v2-iki.mp4`: 6.6 s, 1280x720, 30 fps, H.264 + AAC, same `kit-line.wav` and cues as round 4.
`ffmpeg -f null -` decodes it without errors.

Round 4 manual fixes, tried without them first:
- Needed: layout overrides, but different ones. With no `layout`, `compose_layers_from_parts` sized `hair_front` to
  660x500 and drew it over the whole face like a wig (`preview-nolayout.png`, `compose-output-nolayout.txt`), and
  placed the body top at y 796 with a gap under the head. Final `compose-args.json` sets `body` to cx 550, cy 765,
  w 620 and `hair_front` to cx 550, cy 345, w 130. No `mouth_inner` override was needed (round 4 used w 100).
- Needed: one new exclusion in `cut-parts.mjs`. The body search box overlapped the bottom of the mouth interior
  (a tongue fragment at the box's top left), so a 140x33 px rectangle is cleared from the body cut.
- Not needed: the hair_front placeholder (the real tuft is used), hook-flick trimming, interior outline erosion and
  bounding box fill, the 3 px despill limit was kept as is (the interior is still cut without despill). The two mouth
  fixes are still in the script, off by default (`FIX_FLICKS=1`, `FIX_INTERIOR=1`), and were not run.

Tool lines (full text in the `*-output.txt` files):
- `compose_layers_from_parts`: wrote 19 layers; lip line `lips: opening 73 px wide, 32 px tall at its centre under a 3 px line`.
- `measure_layers`: one warning only, `hair_back: missing` (see `measure-output.txt` for the full line). The round 4
  warning that `mouth_inner` was 14% transparent did not appear.
- `auto_rig_from_layers`: `FOLDS: none over 757 poses`; `PHYSICS ok hairSway`; `PHYSICS ok hairTilt`.
- `validate_iki`: `OK`.
- `render_poses`: 25 PNGs written, same FOLDS and PHYSICS lines.

Defects compared with round 4 (frames viewed: the clip at 0.2, 1, 2, 3, 4 and 5 s, the 5 s frame at full size, and
`poses-sheet.png`):
- Gone or not visible: stray hook lines at the cheeks and ears, dark orange eye-socket patches under the brows,
  the chin/chest orange wedge at 5 s, the sideways iris (irises are centred in the whites at rest and at 5 s), the
  pale sliver on the far eye (not seen at 5 s). The head is larger relative to the body.
- Better: the nose shows its short vertical line below it in the open-mouth crops, and the open mouth has a visible
  lower lip patch and a cleaner interior.
- Still present: the cheek sides look cut straight on the head at 5 s (vertical edges at the left and right of the
  head near the ears). The closed mouth is still a thin line. On the 5 s turn a small orange step shows at the
  left of the neck below the chin.
- New: the sheet's body ends at the bottom edge of the sheet, so the composed body ends in a flat edge about 170 px
  above the bottom of the canvas. It is visible in the clip frames at 0.2 to 3 s while the camera is wide. The nose
  is small (20x21 px) because the composer sizes it by its dense core. The forehead tuft sits on top of the head
  with a flat top edge above the head outline.

Parts to regenerate in Gemini:
- `body`: draw it extending past the bottom of the sheet area as a full torso (or add a flat-free lower edge), so the
  canvas bottom is covered; neck top flat and a little higher behind the chin.
- `face`: sides of the cheeks with the full fur outline (no straight cut at the cheek sides).
- `mouth_keyed`: a closed lip line with more weight; the philtrum drawn as part of the nose or mouth.
- `hair_front`: round top edge that follows the head curve, so it does not sit above the outline.
- `hair_back`: add one, the only remaining measure warning.

Not verified: the clip's wide-open mouth frames individually, blink, laugh and smile expression frames in the clip,
audio sync by ear (only decoded), any clip frame other than the six listed, the turn poses `turn-m30` and `turn-p30`
at full size (only seen in the small contact sheet), whether `FIX_FLICKS` and `FIX_INTERIOR` still help on this sheet.

## Redrawn open mouth at w 256 (fox-parts-v3)

`assets/image_44c08d26.png` detects as mouth_keyed. At mouth_inner w 256, measure_layers reports only hair_back missing. lip_lower green left is gone: edge-green pixels 46 (v2) -> 0. Criterion 7 of specs/M1-placement.md is met for the fox with no change to the placement rule. The part passed placement but failed mouth-corners (9.6 %, limit 5) until the trim fix below. See lab/chars/fox-parts-v3/place-output.txt.

### Trim fix for the wide mouth (fox-parts-v3)

Cause: `trimFlicks` used sizes tuned for sheet 1 (mouth 275 px wide). On the redrawn mouth the crop is 603x306, the fill runs x 51-552 (502 px wide) and the hooks reach 48 px past each end of the fill. The old trim cleared a 14 px strip over 40 rows, so most of each hook stayed. mouth-corners stayed 9.6 %.

Fix (packages/parts/src/mouth-fixes.ts, commit ef4bda9): the four FLICK_ sizes are multiplied by the larger of the sheet scale and opaque width / `FLICK_REF_WIDTH` (275). The width is the full opaque width of the raw crop (hooks included), 597 px, so the factor is 597 / 275 = 2.17. An earlier note here said 1.83 (fill width 502 / 275). That was wrong. The width is read before `dropSpecks`; the trim has to come first because `dropSpecks` removes the pieces the trim cuts off. On this mouth the width is 597 px before and after `dropSpecks`. A synthetic test in `packages/parts/test/mouth-fixes.test.ts` covers the scaling.

Result with `parts detect`, `check`, `fix` on assets/image_44c08d26.png:

| | before | after |
|---|---|---|
| mouth-corners, redrawn mouth | 9.6 % | 3.6 % (limit 5, passes) |
| mouth-corners, sheet 1 | 11.1 % | 4.9 % (unchanged) |
| mouth_keyed bbox | 210,380,603,306 | 241,380,541,306 |

The outline around the green opening is closed and unbroken in `lab/chars/fox-parts-v3/parts/mouth_keyed.png`. The corners end in flat stubs.

measure_layers on the composed fox, same layout.json (placement unchanged), mouth_inner w 256:
- Checks: only `hair_back: missing`. `lip_lower green left` is absent.
- The mouth_keyed crop is now 541 px wide, not 603, and the layout scales it to the same w, so the mouth draws 603 / 541 = 1.11 times larger. Changed rows (before, 603 px crop -> after, 541 px crop): lip_lower 206x103 -> 231x117, lip_upper 256x33 -> 256x23, mouth_inner 214x84 -> 238x94, mouth_teeth 155x25 -> 173x28, mouth_tongue 118x30 -> 131x34. Opening 214x83 under a 6 px line -> 238x93 under a 7 px line. No slit below MouthOpen 0.05.
- Crop: lab/chars/fox-parts-v3/mouth-widths/w256-trimmed.png (300x180 at x 400, y 609 of preview.png, same method as w256-fixed.png).
- Visible in the crop: the hook ticks at the mouth corners are gone. Thin vertical lines above the lip line remain in both crops. Their origin is below.

### Ticks above the lip line (fox-parts-v3): origin is Iki's closed-mouth redraw

Symptom: thin dark vertical ticks, 1 to 2 px wide and 6 px tall (measured at x 444, line 284), stand above the lip line near both corners of the composed mouth (w256-fixed.png, w256-trimmed.png, x 35-60 and x 240-270 of the crop).

Method: parts in `lab/chars/fox-parts-v3/parts` composed with `layout.json` in a scratch dir (`compose_layers_from_parts`, mouth_inner w 256), then column scans of every layer and of `preview.png`.

Evidence:
- `mouth_keyed.png` (541 px wide): rows 0 to 33 are empty (one 5 px speck at row 2). The line starts at row 34 as a solid wedge. No ticks.
- `lip_upper.png` (layer, 256x23 at 550,645): at x 444 the dark rows are 640 to 647. No pixel above row 640 and none in columns 435, 438, 444, 446, 455, 460. See `lab/chars/fox-parts-v3/ticks/lip_upper-x8.png`.
- `preview.png` at x 444: dark rows 634 to 645. The line top there is 640, so the tick is 6 px. No layer has a dark pixel at (444, 634..639): face and body are 0 dark, lip_upper alpha starts at row 638, mouth_inner at row 647. See `ticks/preview-x8.png`.
- Iki's composer draws `preview.png` from `closedLips` (a column resample of `lip_upper` and `lip_lower` by the rest shift `mouthRestShift`), not from the layer files. The rig renders the same shift: `poses/rest.png` of the rig built from these layers shows the same ticks (`ticks/rig-rest-x8.png`).
- Binarising the alpha of `mouth_keyed` (alpha >= 128 gives 255, else 0) and composing again leaves the tick columns unchanged. Anti-aliasing of the outline is not the cause.
- Width dependence (tick columns per lip line columns, `parts check-composed`): mouth_inner w 200 gives 0 %, w 230 1.7 %, w 256 2.7 %, w 280 4.3 %, w 320 7.2 %.
- fox-parts-v2 (275 px mouth, w 256) 0 %, fox-parts 0 %. The 2 columns that a first version of the check flagged on v2 (x 549, 550) are the nose line under the nose. It is art, and the check skips columns under the nose layer.

Conclusion: the ticks come from Iki's composer split and rest warp, not from the source mouth (`assets/image_44c08d26.png`) and not from the part PNGs. A part-level check cannot see them, and the mouth-corners rule is not the place. I did not isolate the line of Iki code that produces the spikes. The measured behaviour is: spikes appear in the redrawn `lip_upper` where the layer is scaled down from a wide part, and their count grows with the placed width.

Fix location: composition level. `parts check-composed <layers-dir>` (`packages/parts/src/composed.ts`) measures the rule `lip-ticks` on `preview.png`. Limit 1 % (chosen). fox-parts-v3 at w 256 measures 2.7 % and fails. The layout in `fox-parts-v3/layout.json` is unchanged in this commit. A w of 200 measures 0 % but changes the mouth size, which is a placement decision. The ticks are an Iki issue to report.

Placement decision (FEAT-002): `parts place` now sets mouth_inner w 218 (0.85 times the landmark width, the largest width with `lip-ticks` under 1 %: w 218 ok, w 219 1.4 %) with the part top at the mouth box top, and puts the nose line end on the lip line (nose cy 626, was 665). Gap 1 px on the composed image. See specs/M1-placement.md, "Nose and mouth", and `fox-parts-v3/nose-line-w218.png`.

## Round 6: fox parts v3 composed, rigged and rendered

Branch `feat/parts-ticks-nose-line`, after the lip-ticks check and the nose line placement (commits 6f5862b, 0fdecff). Inputs: `chars/fox-parts-v3/parts/` and `layout.json` (nose cx 550 cy 626 w 96, mouth_inner cx 550 cy 724 w 218). Commands run from the installed lab with the scripts in `chars/fox-parts-v3/` (copies of the round 5 scripts). Full tool text is in the `*-output.txt` files there.

Tool results:
- `compose_layers_from_parts`: wrote 19 layers. Lip line: `lips: opening 203 px wide, 79 px tall at its centre under a 6 px line, no slit below MouthOpen 0.05`. Only warning: `hair_back: missing`. Sizes: nose 97x104 (round 5: 20x21), mouth_inner 203x80 (round 5: 73 wide).
- `auto_rig_from_layers`: wrote `out/fox-parts-v3.iki`. FOLDS: only the two by-design lash_smile flips and the by-design closures. `PHYSICS ok hairSway` and `PHYSICS ok hairTilt` (the fox has `hair_front`, so physics exists; only `hair_back` is missing).
- `validate_iki`: `OK`.
- `render_poses`: 25 PNGs written, same FOLDS and PHYSICS lines. The tool needed the key `modelPath` (not `model`) and the `outDir` created first. `poses-sheet.png` holds rest, turn-m30, turn-p30, nod-15, blink, gaze, mouth-open 0.6 and mouth-open 1.
- `parts check-composed chars/fox-parts-v3/layers`: `preview lip-ticks ok`.
- Clip: `spikes/iki/render-fox-parts-v3.mjs` (round 5 script, model `fox-parts-v3.iki`) wrote `clips/fox-parts-v3-iki.mp4`: 6.6 s, 1280x720, 30 fps, 198 frames, 882801 bytes (round 5: 648220). Render time 15 s.

Defects compared with round 5 (frames viewed: clip at 1, 2, 3, 4, 5 and 6.2 s for both rounds, mouth crops at 1, 2 and 6.2 s, `rest.png` and `poses-sheet.png`):
- Better: the nose is 97x104 and reads as a fox nose. A vertical nose line runs from the nose down to the lip line at 1 s (frame 30) and 2 s (frame 60). The mouth is 203 px wide and the open mouth at pose mouth-open-1 shows teeth, tongue and lower lip. No lip ticks are visible in the 1 s and 2 s crops.
- New: at 1 s (frame 30) and 2 s (frame 60) an orange tongue tip shows below the lip line on the cream chin, outside the mouth. It is not in round 5.
- New: at 1 s (frame 30) the closed mouth is a white teeth strip under a dark line instead of a thin line. At 2 s (frame 60) the smile shows the same strip.
- Still present: the forehead tuft floats above the head outline with a gap, at 1, 2, 3, 4, 5 and 6.2 s (frames 30 to 186).
- Still present: the body ends in a flat edge above the canvas bottom while the camera is wide (1 s, frame 30).
- Changed: round 5 shows a hair swoop on the forehead. Round 6 shows the tuft only.

Not verified: the 6.2 s mouth (the crop showed the closed laugh eyes, not the mouth), blink and turn frames in the clip, audio sync by ear, frames other than the six listed.

## Round 7: forehead tuft and chin wedge

Branch `fix/parts-tuft-chin` (from origin/main 983f2cd). Inputs: `chars/fox-parts-v3/parts/` (only `face.png` changed), `layout.json` (only `hair_front` changed), the round 6 model settings. Crops: `chars/fox-parts-v3/diagnosis/`.

### Defect 1: the tuft floats above the head

Cause: placement. The round 6 rule put the `hair_front` top at the skull top of `landmarks.json` (y 296) and shrank the part to w 88 (cx 550, cy 330). The skull polygon is a hand polygon. Its top (y 296) is 71 px above the crown of the head plate in `face.png`. Measured in the composed layout: plate crown (first opaque row, centre column) y 367. Tuft base (last opaque row of `hair_front.png` centre column, row 111 of 120) y 358.6. Gap at the centre: 8 px. At the sides the tuft base curves up, so the gap is larger (tuft bottom at 30 % of its width: y 341.8, at 70 %: y 347.4). The part art is not at fault.

Fix: `packages/parts/src/place.ts`. The width is 0.2 of the head width (127, chosen) and the tuft base is 4 px under the plate crown (chosen). New layout: `hair_front` cx 550, cy 329, w 127. `compose_layers_from_parts` reports hair_front 127x96, margins t/b 281/723. Gap before: 8 px at the centre. After: -4 px (overlap).

Crops: `diagnosis/tuft-before-after-rest-x6.png` and `tuft-before-after-turn-p30-x6.png` (left before, right after).

### Defect 2: orange wedge on the chin

Cause: part art, `face.png`. The plate has an orange V (cheek fur) that reaches y 748 inside the cream muzzle, 62 px below the bottom of `lip_upper` (y 686). Layer scan of the round 6 layers, columns 450 to 650, rows 700 to 820: `face` has 3691 orange pixels (rows 700 to 748). `mouth_inner`, `lip_lower`, `lip_upper`, `mouth_tongue` and `mouth_teeth` have none. `mouth_keyed.png` has none. At rest `mouth_inner` (y 675 to 753) covers the V. In a closed pose Iki moves the mouth layers up and the V shows under the lower lip shade (`lip_lower` y 754 to 778 at rest). Round 6 described this as an orange tongue tip. It is not the tongue: `mouth_tongue` has no orange pixel.

Fix: `parts fix-chin` (`packages/parts/src/chin-fix.ts`), run after `parts place`. 2091 px of `face.png` painted cream. New check `chin-v` in `parts check-composed`: before 5227 orange px under the upper lip line (composed with the new layout and the old face), after 0. Limit 10 px (chosen).

Crops: `diagnosis/face-chin-x4.png` (face.png, orange V), `mouth_keyed-x4.png` (no orange), `chin-before-after-rest-x6.png`, `chin-before-after-blink-x6.png`. Remaining art note: faint horizontal bands (1 to 3 levels of cream) show in the filled area at x6 zoom, and two orange slivers of 2 to 3 px stay under the lip line ends.

### Tool results (run in /projects/sandbox/animation-lab)

- `parts place`: exit 0, no warning. Only `hair_front` differs from round 6.
- `compose_layers_from_parts`: 19 layers. Same lip line message. Only warning: `hair_back: missing`.
- `measure_layers`: only `hair_back: missing`.
- `parts check-composed`: `preview: lip-ticks: 0 %`, `face: chin-v: 0 orange px`. Exit 0.
- `auto_rig_from_layers`: same FOLDS and PHYSICS lines as round 6. `validate_iki`: `OK`. `render_poses`: 25 PNGs.
- No regression: head w 636, eyes, nose, mouth, body and iris entries are unchanged in `layout.json`. Part checks on the three sheets: mouth-corners 11.1 to 4.9 (sheet 1), none (sheet 2), 9.6 to 3.6 (redrawn mouth).
- Clip: `spikes/iki/render-fox-parts-v3.mjs`, 198 frames, 1280x720, 30 fps, 16 s render time. `clips/fox-parts-v3-iki.mp4`.

### Frames checked (clip, round 6 against round 7)

- 0.5, 1, 2 s (frames 15, 30, 60): round 6 tuft has a background gap under it. Round 7 tuft base touches the head outline. Nose-tuft crops compared.
- 3.5 s and 5 s (frames 105, 150): tuft sits on the head in round 7 (round 6 gap present).
- Blink frames (found by the minimum of white pixels): 2.43 s (frame 73), 4.73 s (frame 142), 5.57 s (frame 167). Tuft on the head, no chin wedge at the three frames. The 4.73 s frame is also in the head tilt (motion `Tilt` starts at frame 130, 4.33 s): tuft attached with the head rotated.
- Nod at 3.0 s (frame 91): tuft attached, no wedge.
- Closed mouth at 1.0 s (frame 30): no chin wedge.
- Head turn: the clip has no turn motion. Poses `turn-m30` and `turn-p30` in `poses-sheet.png` (and `poses/`): tuft attached, no wedge. Hair sway physics (`hairSway` moves hair_front up to 54.8 model px at a turn step, idle peak 14.7 model px) was not seen to lift the tuft off the head in the viewed frames. Not measured per frame.

### Still present, not fixed (defects 3 and 4)

- Defect 3, white teeth strip at the closed mouth (1.0 s, frame 30; 2 s smile): `mouth_teeth.png` is a layer of 147x23 px at rest (x 478 to 625, y 675 to 697) from Iki's composer. It shows under the lip line at MouthOpen near 0. Cause not traced to a rig parameter. Out of scope.
- Defect 4, flat body edge in the wide shot: the render script's start view is height 1150 from y 20, which reaches y 1170, 70 px under the 1100 px canvas. The body ends at the canvas bottom. Not rechecked in the new clip.

Not verified: audio sync by ear, frames other than those listed, the tuft at the 6.2 s close-up (head out of frame at 6.13 s and later), whether a different Gemini face plate would show a new V.

## Round 8: teeth strip, body edge, tuft join

Branch `fix/fox-teeth-body-tuft`. Inputs: the round 7 state (commit 9d49f83). Changed: `chars/fox-parts-v3/parts/mouth_interior.png`, new `parts/hair_back.png`, `layout.json` (new `hair_back` entry), `compose-args.json`, `rig-args.json`, `spikes/iki/render-fox-parts-v3.mjs`. Before and after screenshots: `docs/pr-screenshots/fox-round8/`.

### Defect 1: white strip at the closed mouth

Cause: the 1 s frame is not at MouthOpen 0. `__step(seconds)` in `spikes/iki/page.ts` uses t = seconds - 0.5, so clip 1.0 s is cue time 0.5 s, Rhubarb shape F, which maps to open 0.3 and form -1. MouthOpen per clip frame (open:form): frames 0 to 20 `0:0`, frame 21 `0.45:-0.36`, frame 27 `0.40:-0.75`, frame 30 (1.0 s) `0.312:-0.968`, frame 51 `0.954`, frame 60 `0.301`, frame 69 `0.002`. Forced renders of the mouth crop (white = r, g, b above 235): open 0 with form 0 and form -1, and open 0.05: 0 white px, so no teeth leak at a true closed mouth. Open 0.312, form -0.968: 26021 white px, 17.8 model px tall of an opening 18.3 model px tall. Open 1, form 0.2: 29205 white px. `mouth_teeth` (149x25, clip mask `mouth_inner`) has two MouthOpenY keyforms (0 and 1), so the band at 0.3 is revealed at almost full height and fills the whole small opening with flat white. The band in `mouth_interior.png` was 34 rows tall.

Fix: new command `parts fix-teeth <parts-dir>` (`packages/parts/src/teeth-fix.ts`, `limitTeeth` in `mouth-fixes.ts`). `TEETH_MAX_HEIGHT` 0.07 (chosen) of the part height and `TEETH_DARK_MAX` 110 (chosen). One fill colour, because a colour per column left streaks. The band shrinks from 34 to 18 rows (1887 px changed). The command is idempotent. Tests: 3 new, they fail if the part PNG is reverted.

| Frame | White px before | White px after |
|---|---|---|
| open 0 | 0 | 0 |
| open 0.312, form -0.968 (1.0 s) | 26021 | 11848 |
| open 1, form 0.2 | 29205 | 13576 |

At 1.0 s the mouth shows the dark interior with the teeth above it. The open mouth (cue D, 1.65 s) still shows teeth and dark interior.

### Defect 2: flat body edge in the wide shot

Cause: camera framing, not placement. The body part (911x479, cy 861 in layout units) ends at layout y 1100.0, the canvas bottom, as `specs/M1-placement.md` criterion 4 requires. The clip camera in `render-fox-parts-v3.mjs` started at view y 20 with height 1150, so its bottom edge was layout y 1105, 5 model px under the canvas. Iki clips the body at the canvas edge. Frames 0 to 8 showed 2 rows of background (screen y 718 and 719) across the body width (screen x 356 to 925).

Fix: `spikes/iki/render-fox-parts-v3.mjs`. The camera centre y is 25 + 60 * e (was 20 + 60 * e, chosen: y 25). The view bottom is 1100 - 260 * e. 16:9 is kept. Body w stays 909, the layout is unchanged.

Background px in rows 714 to 719, x 356 to 924, frames 0 to 11. Round 7: 1066, 1064, 1064, 1064, 1092, 1092, 1091, 1086, 1026, 125, 0, 0. Round 8: 0 in all 12 frames.

### Defect 3: tuft not joined to the head

Cause: the base of `hair_front.png` is a pointed single strand. `HAIR_FRONT_OVERLAP` 4 seats only the centre column under the crown (y 367). The side wings end 20 to 48 px above it. At rest the tuft touched the head outline at x 540 to 553 (about 30 of 127 model px). Gaps from the tuft bottom to the crown: 48 px at x 485, 27 at x 500, 19 at x 520, 6 at x 560, 14 at x 580, 34 at x 600. Gap columns: rest 98 of 127, turn-p30 118, turn-m30 88.

Rejected attempts (both drawn in `hair_front.png`, over the face):

1. Column fill (`parts fix-tuft`, commit 7af3f1f): fill each column down to the centre-column base. Edge slope 4 left white wedges. Slope 20 (`TUFT_EDGE_SLOPE`) closed them. A full-height edge column made `measure_layers` report the part as 56 % edge opaque. Result: a flat orange block with slanted corners and no outline. Rejected, it reads blockier than the pointed tuft.
2. Crown-floor legs (commit aaa2f78): fill each column down to the `face.png` crown plus 4 px, sides rising 2 rows per column (`TUFT_EDGE_SLOPE` 2), outline radius 2.5 px. Gap columns fell from 54 of 126 to 26 of 127 at rest, 60 of 134 to 33 of 131 at turn-p30 and 63 of 134 to 39 of 124 at turn-m30. The result read as two slanted legs with flat dark bottoms standing on the head outline, with a seam under the centre strand. Rejected.

Fix (chosen): draw the tuft behind the face. Iki accepts an optional `hair_back` layer under `face`. `hair_front.png` is the unchanged round 7 source art (9d49f83). `parts fix-tuft <parts-dir> <layout.json>` (`packages/parts/src/tuft-fix.ts`) writes `hair_back.png`: the tuft filled down behind the head with concave sides (`TUFT_SIDE_RUN` 24, chosen). The head outline draws over the join, so no base outline is drawn. `parts place ... --hair-back` adds the layout entry: `hair_back` cx 550, cy 329, w 127, the frame of `hair_front`. `compose-args.json` carries both entries, because Iki requires `hair_front`. `rig-args.json` lists `hair_back.png` and not `hair_front.png`. `TUFT_EDGE_SLOPE` and `TUFT_TURN_MARGIN` are removed. Layout values unchanged: head w 636, eye spacing 34.4 %, nose 15.1 %, mouth 34.3 %, body w 909. Tests: 92 pass, they fail if `hair_back.png` is removed. Tuft lowest visible row y 376, brow tops y 419.6.

### Tool results (run in /projects/sandbox/animation-lab)

- `compose_layers_from_parts`: no warning.
- `measure_layers`: all geometry checks passed. `hair_back: missing` is gone.
- `parts check-composed`: `lip-ticks: 0 %`, `chin-v: 0 orange px`.
- `auto_rig_from_layers`: `PHYSICS: no rigs`. FOLDS lines unchanged.
- `validate_iki`: `OK`.
- `render_poses`: 25 PNGs. `poses-sheet.png` regenerated.
- Part checks: mouth-corners sheet 1 11.1 to 4.9 %, sheet 2 no fix, redrawn mouth 9.6 to 3.6 % (unchanged).
- Irises against the eye-white centre of mass (canvas px): left dx 0.48, dy -0.48. Right dx -0.93, dy -0.48. All within 1 px.
- `npx tsc --noEmit` clean. `npm test`: 92 passed (round 7: 81).
- Clip: `render-fox-parts-v3.mjs`, 198 frames, 1280x720, 30 fps, 17 s render.

### Side effects

- `auto_rig_from_layers` reports `PHYSICS: no rigs`. Iki builds the hair sway rig only when `hair_front` is rigged, so the tuft no longer sways. It moves with its own warp on turn, nod and tilt.
- `measure_layers` no longer reports `hair_back` missing.
- The tuft silhouette sides are boxier than the round 7 pointed strand, because of the concave fill.

### Frames checked (clip time = frame / 30; cue time = clip time - 0.5 s)

- 0 s: wide shot, no flat body edge.
- 1.0 s: dark interior with teeth, no white strip.
- 1.65 s: cue D, open mouth with teeth.
- 2.2 s: cue X, closed mouth, one lip line.
- 3.0 s: nod, tuft attached.
- about 3.2 s: gaze.
- 4.33 s, 4.67 s, 5.0 s: tilt, tuft attached.
- 6.6 s: eyes closed.
- Tuft attached in every frame listed. Poses `rest`, `turn-p30`, `turn-m30`, `nod-15`: tuft joined to the crown, no legs, no seam, wing triangles closed.

### Not verified

- Blink frames other than 6.6 s.
- Nod and tilt: checked by eye at montage size, not measured.
- Audio sync by ear.
- The 6.2 s close-up.
- A different Gemini face plate.

## Round 9: lip ticks on a resized keyed mouth (fix-ui parts of sheet 1)

Inputs: `assets/image_2d6cf6ec.jpg` cut, fixed and approved in the fix UI; `mouth_keyed.png` 251x162 placed at mouth_inner w 218. `@ikijs/mcp` 0.41.0.

- Symptom: `lip-ticks` 5 % (11 of the lip line columns), dark vertical spikes along the lip line in every frame. Width sweep: w 150 0 %, 170 1.8 %, 190 3.7 %, 200 4.5 %, 218 5 %, 240 4.2 %.
- Every tick column (457, 458, 465, 483, 489, 491, 497, 602, 614, 633, 635) is a column where `lip_lower.png` has a thin dark sliver.
- Cause: `splitLipSet` keeps up to 3 x stroke dark rows under the opening as outline and stops at the first pixel with luma 150 or more. In the frame Iki splits (the keyed mouth resized to w 218, green un-mixed), the pixel right under the opening is light and partly transparent (alpha 129-193, luma 150-164) in the side columns. The band ends at once, that pixel becomes the skin row, and the dark outline below it is copied to `lip_lower`. The closed-mouth warp moves `lip_lower` up and stretches it into the spikes.
- Tried and dropped: removing the detached lower-lip crescent (still 5 %), filling the gap to it (5 %), snapping the green fringe to #00FF00 (Iki: "green outside the opening"), painting the fringe with the outline colour (7.8 %). Iki resizes and keys after us, so it rebuilds the fringe.
- Fix: `lab/lib/patch-iki.mjs` (run by `setup.sh`). A partly transparent pixel continues the band. After it: `lip-ticks` 0 % on the approved parts and on sheet 1 through `packages/animate`. The patch is pinned to 0.41.0 and refuses another version.
- Still reported after the patch: `mouth_inner: 14% of the opening is transparent` and `lip_lower: green left`, and the beige crescent floats under the closed mouth.
- Crescent: it is the sheet's lower lip, drawn about 10 px under the outline. Removing it makes Iki refuse the mouth ("no lip_lower after the split"). `parts fix-lower-lip` (`packages/parts/src/lip-fix.ts`, run by `packages/animate`) fills the gap column by column and paints gap and piece the muzzle colour of `face.png` (253, 245, 226 on sheet 1). After it: no crescent in the 0.2, 0.9 and 1.6 s crops, and both warnings above are gone. Sheet 2 has no floating piece: 0 px changed.

## Round 10: first live redraw (specs/M1-redraw.md)

- One live `GeminiRedraw` call (`gemini-2.5-flash-image`) through `animate --redraw` on sheet 1, made by mistake during a missing-key test (about US$0.04). The body came back 371x451, passed every part rule, and was kept on the first attempt. The request and response shapes in `packages/parts/src/redraw/gemini.ts` work against the live API.
- Offline (`--redraw --offline`), the recorded body (`packages/parts/test/recorded/body.png`, 472x776) has a tall neck stub. The body cut keeps only its top 146 rows, so the video shows a flat-topped block under the head. The live body has a short neck and does not show it. Fixed: neck stubs (top rows under 0.6 of the widest row) measure 123 to 135 canvas px on the bodies of both sheets, the fix-UI body and the live body, and 364 on the recorded one. `packages/animate` now cuts a stub longer than 140 px from the top (recorded body 472x776 to 472x657) before the bottom cut, and the offline video shows the shoulders.
- Criterion 11 (both sheets, live) is not done: one call on sheet 1 only.
