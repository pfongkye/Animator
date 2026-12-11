# M0: Reproducible lab

## Problem

The lab runs only in the sandbox where it was written. `node_modules`, the Kokoro models, Rhubarb, ffmpeg and the bundled harness are not committed. Some commands are not documented in `lab/README.md`.

## Scope

- A setup script `lab/setup.sh` that performs every step in the "Setup" section of `lab/README.md`: `npm install`, Python venv and `requirements.txt`, ffmpeg link, Kokoro model download, clones of Bone-2D, rigby2d and iki into `lab/tools/`, Rhubarb 1.14.0 download.
- Pinned versions: each clone uses a fixed commit hash, and each download has a SHA-256 checksum, both recorded in `lab/setup.sh`.
- A check script `lab/check.sh` that reports each missing prerequisite by name.
- Every command needed to rerun a clip is documented in `lab/README.md`, with its output path.
- Out of scope: committing models or binaries, CI.

## Acceptance criteria

1. On a fresh clone of the repo on Ubuntu 22.04 with Node 22 and Python 3.11, `lab/setup.sh` exits 0 and `lab/check.sh` exits 0.
2. Running `lab/setup.sh` a second time exits 0 and downloads nothing.
3. A wrong checksum makes `lab/setup.sh` exit non-zero and name the file.
4. `lab/check.sh` exits non-zero and names the missing item when `lab/models/kokoro-v1.0.onnx` is deleted.
5. Following only `lab/README.md`, the fox parts clip `lab/clips/fox-parts-iki.mp4` is rerendered. Its frame count and resolution match the committed clip.
6. `lab/README.md` lists every script in `lab/chars/` and `lab/spikes/` that a user runs, with its command line.
7. No downloaded model, binary or `node_modules` is committed. `git status` is clean after setup.
