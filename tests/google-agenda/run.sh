#!/usr/bin/env bash
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
DIST="$(mktemp -d "${TMPDIR:-/tmp}/dito_ag035_dist.XXXXXX")"
trap 'rm -rf "$DIST"' EXIT

npx --prefix "$REPO" tsc -p "$REPO/api/tsconfig.json" --outDir "$DIST" --module nodenext --moduleResolution nodenext --target es2022 --skipLibCheck --noEmit false
echo '{"type":"module"}' > "$DIST/package.json"
ln -sfn "$REPO/node_modules" "$DIST/node_modules"

node "$REPO/tests/google-agenda/test_ag_03_5.mjs" "$REPO" "$DIST"
