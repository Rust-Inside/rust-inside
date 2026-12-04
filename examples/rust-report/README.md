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

## Attach photos and videos to a report

Set the allowed file extensions in the server’s `.env` and restart the server. Clients fetch the policy again before the next upload.

```dotenv
REPORT_IMAGE_EXTENSIONS=jpg,jpeg,png
REPORT_VIDEO_EXTENSIONS=mp4
```

Choose from `jpg`, `jpeg`, `png`, `webp` for photos and `mp4`, `mov` for videos. An empty list disables that kind of attachment. Each file can be up to 16 MiB. The server decodes images, checks the video container and video track, and stores the original bytes against a report owned by the authenticated user.

Apps can call `uploadPolicy()` on the v0.5.0 SDK for picker settings, then pass the report ID and file to `uploadAttachment`.

Authenticated clients fetch both lists and `max_bytes` from `GET /v1/upload-policy`. After submitting a report, send the file as the body of the following request. Success returns HTTP 201 and an `attachment_id`.

```sh
curl -fsS -H "Authorization: Bearer $SAMPLE_API_TOKEN" -H 'Content-Type: application/octet-stream' \
  --data-binary @photo.jpg "http://127.0.0.1:8080/v1/reports/$REPORT_ID/attachments?filename=photo.jpg"
```

## Verify with the Swift SDK

On macOS, install Xcode, rustup, Node.js 22+, Python 3, Swift 6+ and curl. From the repository root run:

```sh
bash examples/rust-report/verify.sh
```

The script builds a Swift SDK with the compiled Rust rule inside. The app calls `client.canReport(viewerID, authorID)` locally and `client.report` over HTTP. The app skips its own `post-own` and reports `post-42`. The check also sends a direct self-report, expects HTTP 403 and verifies that SQLite contains exactly one receipt.

Pass an empty directory to keep the generated SDK and database. [Swift client](swift-example/Sources/RpcExample/main.swift) · [Server check and storage](store/src/lib.rs)
