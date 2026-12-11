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

## Setup (what the scripts expect)

Node 22, Python 3.11. Run from this folder.

```bash
npm install
python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
mkdir -p bin && ln -sf "$(python -c 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())')" bin/ffmpeg
# Kokoro model files (GitHub release, ~350 MB), into models/
mkdir -p models && cd models
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
cd ..
# Third-party tools, cloned into tools/ (not committed)
git clone --depth 1 https://github.com/iamgatz/Bone-2D tools/Bone-2D
git clone --depth 1 https://github.com/jaisurya-dev-art/rigby2d tools/rigby2d
git clone --depth 1 https://github.com/zeikar/iki tools/iki
# Rhubarb Lip Sync 1.14.0 Linux release unzipped into tools/rhubarb-bin/
```

The scripts use `@sparticuz/chromium` (a Chromium binary from npm) because the Playwright browser CDN was not reachable
in the sandbox where this was developed.

## Licenses of what was tested

Bone 2D MIT, Iki MIT, Rigby2D Apache-2.0 / MIT (its demo characters are evaluation-only), Rhubarb MIT, Kokoro Apache-2.0.
`assets/image_7fb3a3ac.jpg` is the repository owner's picture.
