#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
# npm/electron-builder cannot run on DevTest (MDM kills unsigned binaries). There the unsigned arm64 and x64
# "App Eraser.app" bundles are packaged in the agent container from this exact commit
# (npm ci --ignore-scripts; npx electron-builder --mac dir --arm64 / --x64 --publish never, signing off)
# and passed in as tarballs; scripts/merge-universal.py joins them into one universal app with lipo.
# Without the tarballs, electron-builder builds the universal app locally.
# Preserve the previous signed bundle; macOS may forbid overwriting its sealed files.
if [[ -d "dist/App Eraser.app" ]]; then
  mkdir -p build
  mv "dist/App Eraser.app" "build/App Eraser-$(date +%Y%m%d-%H%M%S).app"
fi
if [[ -n "${APP_ERASER_ARM64_TGZ:-}" && -n "${APP_ERASER_X64_TGZ:-}" ]]; then
  work="$(mktemp -d /tmp/app-eraser-build.XXXXXX)"
  mkdir -p "$work/arm64" "$work/x64" dist
  tar xzf "$APP_ERASER_ARM64_TGZ" -C "$work/arm64"
  tar xzf "$APP_ERASER_X64_TGZ" -C "$work/x64"
  python3 scripts/merge-universal.py "$work/arm64/App Eraser.app" "$work/x64/App Eraser.app" "dist/App Eraser.app"
  rm -rf "$work"
else
  CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir --universal --publish never
  # Builder's output is kept in its own subdirectory; the distribution copy is stable.
  ditto "dist/mac-universal/App Eraser.app" "dist/App Eraser.app"
fi
python3 ../.agents/distribution/prepare.py "$PWD" "$PWD/dist/App Eraser.app"
python3 ../.agents/distribution/sign.py "$PWD" "$PWD/dist/App Eraser.app"
archs=$(lipo -archs "dist/App Eraser.app/Contents/MacOS/App Eraser")
[[ "$archs" == *x86_64* && "$archs" == *arm64* ]] || { echo "Not universal: $archs"; exit 1; }
