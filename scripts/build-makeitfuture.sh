#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir --universal --publish never
# Preserve the previous signed bundle; macOS may forbid overwriting its sealed files.
if [[ -d "dist/App Eraser.app" ]]; then
  mkdir -p build
  mv "dist/App Eraser.app" "build/App Eraser-$(date +%Y%m%d-%H%M%S).app"
fi
# Builder's output is kept in its own subdirectory; the distribution copy is stable.
ditto "dist/mac-universal/App Eraser.app" "dist/App Eraser.app"
python3 ../.agents/distribution/prepare.py "$PWD" "$PWD/dist/App Eraser.app"
python3 ../.agents/distribution/sign.py "$PWD" "$PWD/dist/App Eraser.app"
