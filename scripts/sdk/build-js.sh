#!/usr/bin/env bash
set -euo pipefail

generated="$(cd "${1:?Pass the generated SDK workspace}" && pwd)"
version="${2:?Pass the SDK version}"
output="${3:?Pass the SDK output directory}"
scripts="$(cd "$(dirname "$0")" && pwd)"
if [[ -d "$generated/platforms/web/wasm" ]]; then generated="$generated/platforms/web"; fi
metadata="$(node --input-type=module - "$generated/sdk.json" "$scripts/distribute.mjs" <<'NODE'
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { requireBackend } = await import(pathToFileURL(process.argv[3]));
const sdk = JSON.parse(readFileSync(process.argv[2], 'utf8'));
requireBackend(sdk.backend);
if (sdk.repositories?.web) console.log(sdk.name, sdk.wasmLibrary);
NODE
)"
[[ -n "$metadata" ]] || exit 0
read -r name library <<<"$metadata"
mkdir -p "$output"
output="$(cd "$output" && pwd)"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
target_dir="${CARGO_TARGET_DIR:-$generated/target}"
cargo build --locked --release --target wasm32-unknown-unknown --target-dir "$target_dir" \
  --manifest-path "$generated/wasm/Cargo.toml" --lib
wasm="$target_dir/wasm32-unknown-unknown/release/$library.wasm"
bash "$scripts/pack-wasm.sh" "$wasm" "$name" "$version" "$output/web" "$generated/LICENSE"

# Resolve package names from a clean npm consumer and load the shipped WASM.
cd "$stage"
echo '{"private":true,"type":"module"}' > package.json
npm install --no-save --no-package-lock --ignore-scripts --no-audit --no-fund "$output/web/$name-web-$version.tgz"
node --input-type=module - "$generated/sdk.json"  <<'NODE'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { name, exports, clients = [] } = JSON.parse(await readFile(process.argv[2], 'utf8'));
const sdk = await import(`${name}-web`);
const wasm = new URL('./index_bg.wasm', import.meta.resolve(`${name}-web`));
await sdk.default({ module_or_path: await readFile(wasm) });
for (const { jsName } of exports) assert.equal(typeof sdk[jsName], 'function', jsName);
for (const client of clients) {
  assert.equal(typeof sdk[client.name], 'function', client.name);
  for (const { jsName } of client.methods) assert.equal(typeof sdk[client.name].prototype[jsName], 'function', jsName);
}
NODE
