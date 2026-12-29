#!/usr/bin/env bash
# Installs everything the studio needs inside this folder. Safe to run again: finished steps are skipped.
# Works in Claude's cloud workspace and on GitHub's machines (Linux, 64-bit).
set -euo pipefail
cd "$(dirname "$0")/.."
say() { echo "[setup] $*"; }
need() { command -v "$1" >/dev/null 2>&1; }
again() { local i; for i in 1 2 3; do "$@" && return 0; say "try $i failed: $1"; sleep $((i * 3)); done; return 1; }

need node || { say "Node.js 22 or newer is required"; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || { say "Node.js is too old: $(node -v)"; exit 1; }
if ! need ffmpeg || ! need ffprobe; then say "installing FFmpeg"; again sudo apt-get update -qq; again sudo apt-get install -y -qq ffmpeg; fi

if [ ! -d node_modules/three ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then say "Node packages"; again npm ci --silent --no-audit --no-fund; fi

STAMP=.venv/.ready; WANT="$(cat blender/requirements.txt python/requirements.txt | sha256sum | cut -d" " -f1)"
if [ "$(cat "$STAMP" 2>/dev/null || true)" != "$WANT" ]; then
  say "Blender and Python packages (about 1.1 GB)"
  if need uv; then
    [ -x .venv/bin/python ] || again uv venv -q --python 3.13 .venv
    again uv pip install -q --python .venv/bin/python -r python/requirements.txt
  else
    PY="$(command -v python3.13 || command -v python3)"
    "$PY" -c 'import sys; sys.exit(sys.version_info[:2] != (3, 13))' || { say "Blender 5.3 needs Python 3.13"; exit 1; }
    [ -x .venv/bin/python ] || "$PY" -m venv .venv
    again .venv/bin/python -m pip install -q -r python/requirements.txt
  fi
  .venv/bin/python -c 'import bpy, numpy, kokoro_onnx, soundfile'
  echo "$WANT" > "$STAMP"
fi

if [ "${STUDIO_SKIP_VOICES:-}" != 1 ]; then
  mkdir -p .models
  while read -r sum name; do
    if ! echo "$sum  .models/$name" | sha256sum -c --status 2>/dev/null; then
      say "voice model $name"
      again curl -fsSL --retry 3 -o ".models/$name.part" "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/$name"
      echo "$sum  .models/$name.part" | sha256sum -c --status || { say "$name is damaged"; rm -f ".models/$name.part"; exit 1; }
      mv ".models/$name.part" ".models/$name"
    fi
  done < tools/models.sha256
fi
say "ready"
