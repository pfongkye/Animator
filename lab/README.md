# Animation lab

Experiments that test open-source building blocks for a tool that helps novices make 10-15 minute animations.
Results and conclusions are in [FINDINGS.md](FINDINGS.md). Rendered clips are in `clips/`.

## What is here

| Folder | Contents |
|---|---|
| `lib/` | Headless Chromium launcher (WebGL2 via SwiftShader), static file server, tiny MCP stdio client, Iki tool runner |
| `spikes/bone2d/` | Export Bone 2D's demo fox as a web-game zip, then render a clip frame by frame |
| `spikes/iki/` | Iki engine page with deterministic time stepping, plus clip renderers (Mint sample, Pip, the fox) |
| `spikes/rigby/` | Rigby2D renderer page for an exported skeleton |
| `spikes/audio/` | Kokoro text-to-speech script |
| `chars/pip/` | Synthetic test character: SVG parts, PSD builder, Iki and Rigby2D rigging scripts |
| `chars/fox/` | The fox from `assets/`: landmarks, cut arguments, jaw patch, hand-drawn open mouth |
| `chars/fox-parts/` | The fox cut from the parts sheet `assets/image_2d6cf6ec.jpg`: cut script, layers, `.iki` rig, contact sheets, talking clip `clips/fox-parts-iki.mp4` |
| `clips/` | Output videos |

## Setup

Needs Node 22, Python 3.11, git, curl, unzip and sha256sum. Run from the repository root or from `lab/`.

```bash
lab/setup.sh    # installs everything below, exits non-zero on the first failure
lab/check.sh    # prints "MISSING <item>" for each missing prerequisite, exits 1 if any
```

`setup.sh` does these steps, and skips each one that is already done, so a second run downloads nothing:

| Step | Result | Pin |
|---|---|---|
| `npm ci` | `node_modules/` | `package-lock.json` |
| Python venv and `pip install -r requirements.txt` | `.venv/` | `requirements.txt` |
| ffmpeg link | `bin/ffmpeg`, the static binary inside `imageio-ffmpeg` | `requirements.txt` |
| Kokoro models (GitHub release `model-files-v1.0`, 354 MB) | `models/kokoro-v1.0.onnx`, `models/voices-v1.0.bin` | SHA-256 in `setup.sh` |
| Bone-2D, rigby2d, iki | `tools/Bone-2D`, `tools/rigby2d`, `tools/iki` | commit hash in `setup.sh` |
| Rhubarb Lip Sync 1.14.0 (Linux zip) | `tools/rhubarb-bin/Rhubarb-Lip-Sync-1.14.0-Linux/rhubarb` | SHA-256 in `setup.sh` |

`lab/setup.sh --pipeline` and `lab/check.sh --pipeline` skip the three spike repositories (Bone-2D, rigby2d, iki). `packages/animate` needs only the rest.
A download whose SHA-256 differs from the pin is deleted, and `setup.sh` exits 1 and names the file.
To change a version, edit the pin at the top of `setup.sh`.
None of these files is committed. `git status` is clean after `setup.sh`.

All commands below run from `lab/`. The render scripts overwrite the matching file in `clips/`.
`git checkout clips/<name>.mp4` restores the committed clip.

## Rerun a clip

Every Iki clip needs the same four inputs in `spikes/iki/dist/`: the page bundle, the Rhubarb cues, the voice audio and a `.iki` model.
Do steps 1 to 3 once. Then do step 4 for the clip you want.

```bash
# 1. Bundle the Iki page (writes spikes/iki/dist/page.js and index.html)
npx esbuild spikes/iki/page.ts --bundle --format=esm --target=es2022 --outfile=spikes/iki/dist/page.js
cp spikes/iki/index.html spikes/iki/dist/

# 2. Voice line: Kokoro, voice af_heart, 5.76 s (writes spikes/audio/kit-line.wav)
.venv/bin/python spikes/audio/tts.py

# 3. Mouth cues: Rhubarb on that line (writes spikes/iki/dist/cues.json)
tools/rhubarb-bin/*/rhubarb -f json --extendedShapes GHX -o spikes/iki/dist/cues.json spikes/audio/kit-line.wav

# 4. Model, then render. Example: the fox parts clip
cp chars/fox-parts/out/fox-parts.iki spikes/iki/dist/
node spikes/iki/render-fox-parts.mjs      # writes clips/fox-parts-iki.mp4
```

`clips/fox-parts-iki.mp4` is 6.6 s, 1280x720, 30 fps, 198 video frames. Check a rerender with
`bin/ffmpeg -i clips/fox-parts-iki.mp4 -map 0:v -c copy -f null -`: it prints `frame=  198` and `1280x720`.
The bytes differ from the committed file, so git shows the clip as modified.

## Scripts

Run each command from `lab/`. "Needs" lists the inputs that are not committed.

### Iki clip renderers (`spikes/iki/`)

Each needs steps 1 to 3 above, then its model in `spikes/iki/dist/`. It renders with sound.

| Command | Model to copy into `dist/` first | Output |
|---|---|---|
| `node spikes/iki/render-fox-parts.mjs` | `cp chars/fox-parts/out/fox-parts.iki spikes/iki/dist/` | `clips/fox-parts-iki.mp4` |
| `node spikes/iki/render-fox-parts-v2.mjs` | `cp chars/fox-parts-v2/out/fox-parts-v2.iki spikes/iki/dist/` | `clips/fox-parts-v2-iki.mp4` |
| `node spikes/iki/render-fox-parts-v3.mjs` | `cp chars/fox-parts-v3/out/fox-parts-v3.iki spikes/iki/dist/` | `clips/fox-parts-v3-iki.mp4` |
| `node spikes/iki/render-clip.mjs` | `cp tools/iki/examples/playground/public/mint.iki spikes/iki/dist/` | `clips/iki-talking.mp4` |
| `node spikes/iki/render-pip.mjs` | `cp chars/pip/out/pip.iki spikes/iki/dist/` (build Pip first, see below) | `clips/pip-synthetic.mp4` |
| `node spikes/iki/render-fox-lipset.mjs` | `cp chars/fox/out/fox-lipset.iki spikes/iki/dist/` (build the fox first, see below) | `clips/fox-iki-lipset.mp4` |
| `node spikes/iki/render-fox2.mjs` | `cp chars/fox/out/fox2.iki spikes/iki/dist/` (build the fox first, see below) | `clips/fox-iki-openmouth.mp4` |
| `node spikes/iki/render-fox.mjs` | `fox.iki`. Not rebuildable: its rig arguments were not kept | `clips/fox-iki.mp4` |

Debug helpers, same `dist/` and a mint model: `node spikes/iki/frame.mjs` writes `spikes/iki/test-a.png` and `test-b.png`
(frames at 0.5 s and 1.0 s). `node spikes/iki/debug.mjs` prints the page console, failed requests and the `__ready` flag.

### Fox from the parts sheet (`chars/fox-parts/`, source `assets/image_2d6cf6ec.jpg`)

The committed layers and `.iki` are the output of this chain. Rerunning it reproduces them byte for byte.

```bash
node chars/fox-parts/cut-parts.mjs                                   # parts/*.png. Optional: --outDir <dir>, env SHEET=<sheet path>
node chars/fox-parts/contact-sheet.mjs [partsDir] [out.png]          # parts-sheet.png
node lib/iki-tool.mjs compose_layers_from_parts "$(cat chars/fox-parts/compose-args.json)"   # layers/*.png
node lib/iki-tool.mjs measure_layers '{"layersDir":"chars/fox-parts/layers"}'               # prints the geometry report
node lib/iki-tool.mjs auto_rig_from_layers "$(cat chars/fox-parts/rig-args.json)"           # out/fox-parts.iki
node chars/fox-parts/validate.mjs chars/fox-parts/out/fox-parts.iki                          # prints OK
node chars/fox-parts/render-poses.mjs '{"modelPath":"chars/fox-parts/out/fox-parts.iki","outDir":"chars/fox-parts/poses"}'   # 25 pose PNGs
node chars/fox-parts/poses-sheet.mjs [posesDir] [out.png]            # poses-sheet.png
```

`render-poses.mjs` writes a `--no-sandbox` wrapper at `/tmp/chromium-ns` and runs the Iki `render_poses` tool with it.
`outDir` must exist and sit inside `lab/`. Round 4 committed 8 of the 25 poses, so this run adds 17 untracked PNGs.

### Fox from the parts sheet v2 (`chars/fox-parts-v2/`, source `assets/image_fa0f2925.jpg`)

Same chain with `fox-parts-v2` in place of `fox-parts`, plus a first step that converts the JPEG to PNG.

```bash
node chars/fox-parts-v2/convert-sheet.mjs ../assets/image_fa0f2925.jpg chars/fox-parts-v2/sheet.png   # prints "raw pixel equality: PASS"
node chars/fox-parts-v2/cut-parts.mjs                                # optional env FIX_FLICKS=1 FIX_INTERIOR=1
node chars/fox-parts-v2/contact-sheet.mjs [partsDir] [out.png]
node lib/iki-tool.mjs compose_layers_from_parts "$(cat chars/fox-parts-v2/compose-args.json)"
node lib/iki-tool.mjs measure_layers '{"layersDir":"chars/fox-parts-v2/layers"}'
node lib/iki-tool.mjs auto_rig_from_layers "$(cat chars/fox-parts-v2/rig-args.json)"                 # out/fox-parts-v2.iki
node chars/fox-parts-v2/validate.mjs chars/fox-parts-v2/out/fox-parts-v2.iki
node chars/fox-parts-v2/render-poses.mjs '{"modelPath":"chars/fox-parts-v2/out/fox-parts-v2.iki","outDir":"chars/fox-parts-v2/poses"}'
node chars/fox-parts-v2/poses-sheet.mjs [posesDir] [out.png]
```

### Fox from the parts sheet v3 (`chars/fox-parts-v3/`, source `assets/image_44c08d26.png`)

Parts and `layout.json` come from `parts detect`, `fix` and `place` (see `FINDINGS.md`). Create `layers/`, `out/` and `poses/` first, then run from the installed lab:

```bash
(cd ../packages/parts && node bin/parts.mjs place ../../lab/chars/fox-parts-v3/parts ../../lab/chars/fox/landmarks.json ../../lab/chars/fox-parts-v3/layout.json --hair-back)   # layout.json with a hair_back entry
(cd ../packages/parts && node bin/parts.mjs fix-chin ../../lab/chars/fox-parts-v3/parts ../../lab/chars/fox-parts-v3/layout.json)   # after parts place; paints the face chin V cream
(cd ../packages/parts && node bin/parts.mjs fix-teeth ../../lab/chars/fox-parts-v3/parts)   # limits the teeth band of mouth_interior (idempotent)
(cd ../packages/parts && node bin/parts.mjs fix-tuft ../../lab/chars/fox-parts-v3/parts ../../lab/chars/fox-parts-v3/layout.json)   # writes hair_back.png from hair_front.png: the tuft filled down behind the head (idempotent); needs the hair_back entry from `parts place --hair-back` above
node lib/iki-tool.mjs compose_layers_from_parts "$(cat chars/fox-parts-v3/compose-args.json)"
node lib/iki-tool.mjs auto_rig_from_layers "$(cat chars/fox-parts-v3/rig-args.json)"                 # out/fox-parts-v3.iki
node chars/fox-parts-v3/validate.mjs chars/fox-parts-v3/out/fox-parts-v3.iki
node chars/fox-parts-v3/render-poses.mjs '{"modelPath":"chars/fox-parts-v3/out/fox-parts-v3.iki","outDir":"chars/fox-parts-v3/poses"}'
node chars/fox-parts-v3/poses-sheet.mjs chars/fox-parts-v3/poses chars/fox-parts-v3/poses-sheet.png
(cd ../packages/parts && node bin/parts.mjs check-composed <lab>/chars/fox-parts-v3/layers)   # preview lip-ticks and face chin-v ok
```

Committed results: `chars/fox-parts-v3/poses-sheet.png`, `clips/fox-parts-v3-iki.mp4` (198 frames). Defects are in `FINDINGS.md`, rounds 6 to 8.

### First fox (`chars/fox/`, source `assets/image_7fb3a3ac.jpg`)

```bash
cp ../assets/image_7fb3a3ac.jpg chars/fox/picture.jpg     # input of patch-jaw.mjs (not committed)
node chars/fox/patch-jaw.mjs                              # picture-patched.png
node chars/fox/make-lipset.mjs                            # parts/mouth_keyed.png, parts/mouth_interior.png, parts/lipset-preview.png
mkdir -p chars/fox/layers chars/fox/out
# Lip set version
node lib/iki-tool.mjs cut_layers_from_illustration "$(cat chars/fox/cut-args-lipset.json)"    # layers/*.png
node lib/iki-tool.mjs auto_rig_from_layers "$(cat chars/fox/rig-args-lipset.json)"            # out/fox-lipset.iki
# Open mouth version (empty chars/fox/layers first, both versions write there)
node lib/iki-tool.mjs cut_layers_from_illustration "$(cat chars/fox/cut-args.json)"
node chars/fox/make-mouth-open.mjs                        # layers/mouth_open.png
node lib/iki-tool.mjs auto_rig_from_layers "$(cat chars/fox/rig-args.json)"                   # out/fox2.iki
```

### Pip, the synthetic test character (`chars/pip/`)

```bash
node chars/pip/make-layers.mjs     # layers/*.png and preview.png
node chars/pip/make-psd.mjs        # pip.psd
node chars/pip/iki-rig.mjs         # measure_layers and auto_rig_from_layers, writes out/pip.iki
node chars/pip/mcp-list.mjs        # lists the Iki MCP tools and the auto_rig_from_layers schema
```

### Iki tool helpers (`lib/`, `chars/schema.mjs`)

```bash
node lib/iki-tool.mjs <tool> '<json args>'     # run one Iki MCP tool, prints its text result
node chars/schema.mjs <tool> [<tool> ...]      # print a tool's description and input schema
```

### Bone 2D (`spikes/bone2d/`)

```bash
(cd tools/Bone-2D && npm ci && npm run build)                    # builds tools/Bone-2D/dist
node spikes/bone2d/export-webgame.mjs                            # spikes/bone2d/kit-web-game.zip, editor.png, export-dialog.png
mkdir -p spikes/bone2d/kit && unzip -oq spikes/bone2d/kit-web-game.zip -d spikes/bone2d/kit
node spikes/bone2d/render-clip.mjs                               # clips/bone2d-fox.mp4
```

### Rigby2D (`spikes/rigby/`)

`node spikes/rigby/render-pip.mjs` writes `clips/pip-rigby.mp4`. It reads `spikes/rigby/dist/index.html`, `page.js`,
`pip.json`, `pip.atlas` and `pip.png`. Those files are not rebuildable from this repository:
the `rigby autorig`, `retarget_animation` and `batch_edit` steps that made them were not recorded. The `march` and `wave` animations it plays come from them.
`rigby` itself runs as `node tools/rigby2d/bin/rigby.js <command>`.

The scripts use `@sparticuz/chromium` (a Chromium binary from npm) because the Playwright browser CDN was not reachable
in the sandbox where this was developed.

## Licenses of what was tested

Bone 2D MIT, Iki MIT, Rigby2D Apache-2.0 / MIT (its demo characters are evaluation-only), Rhubarb MIT, Kokoro Apache-2.0.
`assets/image_7fb3a3ac.jpg` is the repository owner's picture.
