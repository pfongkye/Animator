#!/usr/bin/env bash
# Install everything the lab needs. Safe to run again: each step is skipped when its result is already in place.
# Usage: lab/setup.sh [--pipeline]        (from any folder)
#   --pipeline  skip the three spike repositories (step 5). `packages/animate` does not use them.
# Needs: node 22, python 3.11, git, curl, unzip, sha256sum.
# Nothing this script creates is committed (see lab/.gitignore).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

# ---- Pinned versions. Change a pin here and nowhere else. ----
KOKORO_BASE=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
KOKORO_ONNX_SHA256=7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5   # models/kokoro-v1.0.onnx, 325,532,387 bytes
KOKORO_VOICES_SHA256=bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d # models/voices-v1.0.bin, 28,214,398 bytes
RHUBARB_URL=https://github.com/DanielSWolf/rhubarb-lip-sync/releases/download/v1.14.0/Rhubarb-Lip-Sync-1.14.0-Linux.zip
RHUBARB_SHA256=a9a9074862cff47b2d59b8bf399a678a3b0b74f9452ad6ad94cb292913dd8667       # Rhubarb-Lip-Sync-1.14.0-Linux.zip
BONE2D_URL=https://github.com/iamgatz/Bone-2D;                BONE2D_COMMIT=ad40554b4e639094206b752aad55071467b08307
RIGBY2D_URL=https://github.com/jaisurya-dev-art/rigby2d;      RIGBY2D_COMMIT=02ae6054c8d33508767fdc01ac243b59abcd28cb
IKI_URL=https://github.com/zeikar/iki;                        IKI_COMMIT=1eb31a5a4880ca2fdb9fcf9d55badf686f863084
# --------------------------------------------------------------

say() { printf '==> %s\n' "$*"; }
die() { printf 'setup.sh: %s\n' "$*" >&2; exit 1; }

for cmd in git curl unzip sha256sum npm node; do
  command -v "$cmd" >/dev/null || die "missing command: $cmd"
done
[ "$(node -p 'process.versions.node.split(".")[0]')" = 22 ] || die "need Node 22, found $(node -v)"

PY="${PYTHON:-}"
if [ -z "$PY" ]; then
  for c in python3.11 python3 python; do command -v "$c" >/dev/null && [ "$("$c" -c 'import sys;print("%d.%d"%sys.version_info[:2])')" = 3.11 ] && PY=$c && break; done
fi
[ -n "$PY" ] || die "need Python 3.11 (set PYTHON=/path/to/python3.11)"

# fetch_checked <url> <dest> <sha256>: download unless <dest> already matches the checksum.
fetch_checked() {
  local url=$1 dest=$2 want=$3 got
  if [ -f "$dest" ] && [ "$(sha256sum "$dest" | cut -d' ' -f1)" = "$want" ]; then say "have $dest"; return; fi
  say "download $dest"
  mkdir -p "$(dirname "$dest")"
  curl -fL --retry 3 --silent --show-error -o "$dest.part" "$url" || { rm -f "$dest.part"; die "download failed: $dest ($url)"; }
  got=$(sha256sum "$dest.part" | cut -d' ' -f1)
  if [ "$got" != "$want" ]; then
    rm -f "$dest.part"
    die "checksum mismatch for $dest: expected $want, got $got"
  fi
  mv "$dest.part" "$dest"
}

# clone_pinned <url> <dir> <commit>: shallow clone of exactly one commit.
clone_pinned() {
  local url=$1 dir=$2 commit=$3
  if [ -d "$dir/.git" ] && [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null)" = "$commit" ]; then say "have $dir at ${commit:0:10}"; return; fi
  say "clone $dir at ${commit:0:10}"
  rm -rf "$dir"; mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" fetch -q --depth 1 "$url" "$commit" || die "cannot fetch commit $commit of $url into $dir"
  git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD
  [ "$(git -C "$dir" rev-parse HEAD)" = "$commit" ] || die "$dir is not at pinned commit $commit"
}

# 1. Node packages (versions in package-lock.json)
if [ -f node_modules/.package-lock.json ] && [ node_modules/.package-lock.json -nt package-lock.json ]; then
  say "have node_modules"
else
  say "npm ci"; npm ci --no-audit --no-fund
fi
# Iki's lower-lip band patch (see lib/patch-iki.mjs). Runs every time: npm ci undoes it.
node lib/patch-iki.mjs

# 2. Python venv and packages (versions in requirements.txt)
[ -x .venv/bin/python ] || { say "create .venv"; "$PY" -m venv .venv; }
req_sum=$(sha256sum requirements.txt | cut -d' ' -f1)
if [ "$(cat .venv/.requirements.sha256 2>/dev/null || true)" = "$req_sum" ]; then
  say "have .venv packages"
else
  say "pip install -r requirements.txt"
  .venv/bin/python -m pip install -q -r requirements.txt
  echo "$req_sum" > .venv/.requirements.sha256
fi

# 3. ffmpeg: the static binary bundled in imageio-ffmpeg, linked as bin/ffmpeg
mkdir -p bin
ffmpeg_exe=$(.venv/bin/python -c 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())')
ln -sf "$ffmpeg_exe" bin/ffmpeg
say "bin/ffmpeg -> $ffmpeg_exe"

# 4. Kokoro model files
fetch_checked "$KOKORO_BASE/kokoro-v1.0.onnx" models/kokoro-v1.0.onnx "$KOKORO_ONNX_SHA256"
fetch_checked "$KOKORO_BASE/voices-v1.0.bin"  models/voices-v1.0.bin  "$KOKORO_VOICES_SHA256"

# 5. Third-party spike repositories (skipped with --pipeline)
if [ "${1:-}" = "--pipeline" ]; then
  say "skip tools/Bone-2D, tools/rigby2d, tools/iki (--pipeline)"
else
  clone_pinned "$BONE2D_URL"  tools/Bone-2D "$BONE2D_COMMIT"
  clone_pinned "$RIGBY2D_URL" tools/rigby2d "$RIGBY2D_COMMIT"
  clone_pinned "$IKI_URL"     tools/iki     "$IKI_COMMIT"
fi

# 6. Rhubarb Lip Sync 1.14.0 -> tools/rhubarb-bin/Rhubarb-Lip-Sync-1.14.0-Linux/rhubarb
RHUBARB_BIN=tools/rhubarb-bin/Rhubarb-Lip-Sync-1.14.0-Linux/rhubarb
if [ -x "$RHUBARB_BIN" ]; then
  say "have $RHUBARB_BIN"
else
  fetch_checked "$RHUBARB_URL" tools/rhubarb-1.14.0.zip "$RHUBARB_SHA256"
  rm -rf tools/rhubarb-bin; mkdir -p tools/rhubarb-bin
  unzip -q tools/rhubarb-1.14.0.zip -d tools/rhubarb-bin
  chmod +x "$RHUBARB_BIN"
  rm -f tools/rhubarb-1.14.0.zip
fi

say "done. Run lab/check.sh to verify."
