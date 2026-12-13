#!/usr/bin/env bash
# Report every missing prerequisite by name. Exit 0 when all are present, 1 otherwise. Changes nothing.
# Usage: lab/check.sh [--pipeline]        (from any folder). --pipeline skips the three spike repositories.
cd "$(dirname "${BASH_SOURCE[0]}")" || exit 2

missing=0
miss() { printf 'MISSING %s\n' "$*"; missing=$((missing + 1)); }
ok()   { printf 'ok      %s\n' "$*"; }
need_file() { if [ -s "$1" ]; then ok "lab/$1"; else miss "lab/$1 ($2)"; fi; }

for cmd in git curl unzip sha256sum npm node; do
  command -v "$cmd" >/dev/null && ok "command $cmd" || miss "command $cmd"
done

if command -v node >/dev/null; then
  [ "$(node -p 'process.versions.node.split(".")[0]')" = 22 ] && ok "node 22" || miss "node 22 (found $(node -v))"
fi

if [ -x .venv/bin/python ]; then
  [ "$(.venv/bin/python -c 'import sys;print("%d.%d"%sys.version_info[:2])')" = 3.11 ] && ok "lab/.venv python 3.11" || miss "lab/.venv python 3.11"
  for mod in kokoro_onnx soundfile imageio_ffmpeg; do
    .venv/bin/python -c "import $mod" 2>/dev/null && ok "python package $mod" || miss "python package $mod (run lab/setup.sh)"
  done
else
  miss "lab/.venv (run lab/setup.sh)"
fi

for pkg in @ikijs/engine @ikijs/format @ikijs/mcp @sparticuz/chromium playwright-core esbuild pngjs ag-psd sharp; do
  [ -f "node_modules/$pkg/package.json" ] && ok "npm package $pkg" || miss "npm package $pkg (run lab/setup.sh)"
done

if [ -x bin/ffmpeg ] && bin/ffmpeg -version >/dev/null 2>&1; then ok "lab/bin/ffmpeg"; else miss "lab/bin/ffmpeg (run lab/setup.sh)"; fi

need_file models/kokoro-v1.0.onnx "Kokoro model, run lab/setup.sh"
need_file models/voices-v1.0.bin  "Kokoro voices, run lab/setup.sh"

if [ "${1:-}" != "--pipeline" ]; then
  for t in Bone-2D rigby2d iki; do
    [ -d "tools/$t/.git" ] && ok "lab/tools/$t" || miss "lab/tools/$t (run lab/setup.sh)"
  done
fi
if ls tools/rhubarb-bin/*/rhubarb >/dev/null 2>&1 && [ -x "$(ls tools/rhubarb-bin/*/rhubarb | head -1)" ]; then
  ok "lab/tools/rhubarb-bin/*/rhubarb"
else
  miss "lab/tools/rhubarb-bin/*/rhubarb (Rhubarb 1.14.0, run lab/setup.sh)"
fi

if [ "$missing" -gt 0 ]; then printf '%d missing\n' "$missing"; exit 1; fi
echo "all prerequisites present"
