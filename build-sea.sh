#!/usr/bin/env bash
#
# build-sea.sh — Build the Single Executable Application (SEA)
#
# This script:
#   1. Bundles all TypeScript into one JavaScript file using esbuild
#   2. Generates a SEA preparation blob using Node.js
#   3. Copies the Node.js binary and injects the blob into it
#
# The result is a single binary (dist/code-harness) you can copy anywhere
# and run without needing Node.js or npm installed.
#
# Requirements:
#   - Node.js 20+ (with SEA support)
#   - npm dependencies installed (run `npm install` first)
#
set -euo pipefail

# Clean previous build
rm -rf dist/
mkdir -p dist

echo "==> Step 1: Bundle TypeScript into a single JS file"
npx esbuild src/index.ts \
  --bundle \
  --platform=node \
  --target=node20 \
  --format=cjs \
  --outfile=dist/bundle.js

echo "==> Step 2: Generate the SEA preparation blob"
node --experimental-sea-config sea-config.json

echo "==> Step 3: Copy the Node.js binary"
cp "$(command -v node)" dist/code-harness

echo "==> Step 4: Remove code signature (macOS only)"
if [[ "$(uname)" == "Darwin" ]]; then
  codesign --remove-signature dist/code-harness
fi

echo "==> Step 5: Inject the SEA blob into the binary"
npx postject dist/code-harness NODE_SEA_BLOB dist/sea-prep.blob \
  --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2 \
  --macho-segment-name NODE_SEA

echo "==> Step 6: Re-sign the binary (macOS only)"
if [[ "$(uname)" == "Darwin" ]]; then
  codesign --sign - dist/code-harness
fi

echo ""
echo "✅ Done! Binary is at: dist/code-harness"
echo "   Run it with: ./dist/code-harness"
ls -lh dist/code-harness
