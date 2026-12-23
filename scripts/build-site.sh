#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
build_tmp="$(mktemp -d)"
trap 'rm -rf "$build_tmp"' EXIT

# The published UMD bundle is self-contained. Use the pinned npm release and
# keep the SDK on the same origin as the app. No package scripts are run.
archive="$(npm pack --ignore-scripts --pack-destination "$build_tmp" @supabase/supabase-js@2.121.0 --silent)"
mkdir -p dist/vendor
cp site/app.js site/config.js site/index.html site/manifest.webmanifest site/icon-192.png site/icon-512.png dist/
tar -xOf "$build_tmp/$archive" package/dist/umd/supabase.js > dist/vendor/supabase.js
tar -xOf "$build_tmp/$archive" package/LICENSE > dist/vendor/LICENSE
node --check dist/app.js
node --check dist/config.js
node --check dist/vendor/supabase.js
node -e 'JSON.parse(require("node:fs").readFileSync("dist/manifest.webmanifest", "utf8"))'
