#!/usr/bin/env bash
set -euo pipefail

wasm="${1:?Pass the compiled WASM library}"
name="${2:?Pass the SDK package name}"
version="${3:?Pass the SDK version}"
destination="${4:?Pass the web package output directory}"
license="${5:-}"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

package="$stage/web"
mkdir -p "$destination"
wasm-bindgen --target web --out-name index --out-dir "$package" "$wasm"
node --input-type=module - "$package" "$name-web" "$version" module <<'NODE'
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [directory, name, version, type] = process.argv.slice(2);
const path = join(directory, 'package.json');
const generated = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
const manifest = { ...generated, name, version, type, main: './index.js', types: './index.d.ts' };
writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
NODE
if [[ -f "$license" ]]; then cp "$license" "$package/LICENSE"; fi
# Pack the whole bindgen output, including any generated JS snippets.
npm pack "$package" --ignore-scripts --pack-destination "$destination"
