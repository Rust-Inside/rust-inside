# One report rule in Rust and Swift

[한국어](README.ko.md)

Users can report someone else's post. The Swift app and Rust server both run [`can_report`](policy/src/lib.rs). The app checks IDs from the feed. The server looks up the authenticated account and the current post author in SQLite before saving a report.

## Run the server

From the repository root with stable Rust installed, run:

```sh
cd examples/rust-report
cp .env.example .env
```

Set the SQLite file URL and `SAMPLE_API_TOKEN` in `.env`. The example uses `sqlite://./reports.sqlite`. Generate a token with `openssl rand -hex 32`, save it in the file and start the server.

```sh
cargo run --locked
```

The first run creates the SQLite file, tables and sample posts, then listens on `http://127.0.0.1:8080`. Restarting with the same database keeps existing reports. The sample token identifies the demo user `martin`.

## Verify with the Swift SDK

On macOS, install Xcode, rustup, Node.js 22+, Python 3, Swift 6+ and curl. From the repository root run:

```sh
bash examples/rust-report/verify.sh
```

The script builds a Swift SDK with the compiled Rust rule inside. The app calls `client.canReport(viewerID, authorID)` locally and `client.report` over HTTP. The app skips its own `post-own` and reports `post-42`. The check also sends a direct self-report, expects HTTP 403 and verifies that SQLite contains exactly one receipt.

Pass an empty directory to keep the generated SDK and database. [Swift client](swift-example/Sources/RpcExample/main.swift) · [Server check and storage](store/src/lib.rs)
