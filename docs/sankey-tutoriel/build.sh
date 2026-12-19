#!/usr/bin/env bash
# Reconstruit index.html puis le PDF (Git Bash, Node et Edge).
set -euo pipefail
cd "$(dirname "$0")"
node build.mjs
profil="$(mktemp -d)"
"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless --disable-gpu --no-pdf-header-footer \
  --user-data-dir="$(cygpath -m "$profil")" --print-to-pdf="$(cygpath -m "$PWD")/sankey-tutoriel.pdf" \
  "file:///$(cygpath -m "$PWD")/index.html"
