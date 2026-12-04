# Rust report server and Swift client

[한국어](README.ko.md)

Swift calls `client.report("post-42", .spam)`. Rust authenticates the caller, writes the report to SQLite and returns a receipt.

Run from the repository root with stable Rust, Node.js 22+, Python 3, Swift 6+ and curl.

```sh
bash examples/rust-report/verify.sh
```

Pass an empty directory to keep the generated routes, Swift SDK, OpenAPI spec and database. [API](src/api.rs) · [Server](src/main.rs) · [Storage](src/server/mod.rs)
