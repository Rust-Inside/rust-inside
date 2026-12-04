#!/usr/bin/env bash
set -euo pipefail
example="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$example/../.." && pwd)"
if (( $# > 1 )); then echo "Usage: $0 [empty output directory]" >&2; exit 2; fi
temporary=""
if (( $# )); then
  mkdir -p "$1"
  output="$(cd "$1" && pwd)"
else
  temporary="$(mktemp -d)"
  output="$temporary"
fi
pid=""
cleanup() {
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  if [[ -n "$temporary" ]]; then rm -rf -- "$temporary"; fi
}
trap cleanup EXIT
rustup target add wasm32-unknown-unknown
node "$root/scripts/sdk/generate-rpc.mjs" "$example/rust-inside.json" "$output"
diff -u "$example/src/generated/routes.rs" "$output/routes.rs"
export RUST_INSIDE_ROUTES="$output/routes.rs" REPORT_DATABASE="$output/reports.db"
export DATABASE_URL="sqlite://$REPORT_DATABASE"
SAMPLE_API_TOKEN="$(python3 -c 'import secrets; print(secrets.token_hex(24))')"
export SAMPLE_API_TOKEN
server="$(cargo build --manifest-path "$example/Cargo.toml" --locked --bin reports --message-format=json |
  python3 -c 'import json,sys; print(next(m["executable"] for m in list(map(json.loads, sys.stdin)) if m.get("executable")))')"
python3 "$example/check-startup.py" "$server"
RUST_INSIDE_BIND=127.0.0.1:0 "$server" >"$output/server.log" 2>&1 &
pid=$!
for ((i=0; i<100; i++)); do
  origin="$(sed -n 's/^Listening on /http:\/\//p' "$output/server.log")"
  if [[ -n "$origin" ]]; then break; fi
  if ! kill -0 "$pid" 2>/dev/null; then cat "$output/server.log" >&2; exit 1; fi
  sleep 0.1
done
: "${origin:?Rust server startup timed out}"
status() { curl -sS --max-time 5 -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' "$@" "$origin/rpc/report"; }
[[ "$(status -d '{"target_id":"post-42","reason":"SPAM"}')" == 401 ]]
[[ "$(status -H "Authorization: Bearer $SAMPLE_API_TOKEN" -d '{"target_id":"post-42","reason":"SPAM","reporter_id":"other"}')" == 400 ]]
[[ "$(status -H "Authorization: Bearer $SAMPLE_API_TOKEN" -d '{"target_id":"post-own","reason":"SPAM"}')" == 403 ]]
[[ "$(status -H "Authorization: Bearer $SAMPLE_API_TOKEN" -d '{"target_id":"missing","reason":"SPAM"}')" == 404 ]]
cp -R "$example/swift-example" "$output/swift-example"
result="$(SAMPLE_ATTACHMENT="$example/fixtures/frame.png" swift run --package-path "$output/swift-example" RpcExample "$origin")"
echo "$result"
grep -qx 'Skipped post-own' <<< "$result"
receipt="$(awk '$1 == "Reported" && $2 == "post-42" {print $3}' <<< "$result")"
test -n "$receipt"
python3 - "$REPORT_DATABASE" "$receipt" <<'PY'
import sqlite3, sys
with sqlite3.connect(sys.argv[1]) as db:
    rows = db.execute("SELECT report_id, reporter_id, target_id, reason FROM reports").fetchall()
    assert rows == [(sys.argv[2], "martin", "post-42", "SPAM")], rows
    assert db.execute("SELECT report_id, filename, media_type FROM report_attachments").fetchall() == [(sys.argv[2], "frame.png", "image/png")]
PY
echo "Verified Rust HTTP server, Swift SDK and persisted report $receipt"
