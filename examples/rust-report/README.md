# Rust report server and Swift client

[한국어](README.ko.md)

Swift calls `client.report("post-42", .spam)`. The Rust server authenticates the request, inserts the report into SQLite and returns the receipt. With stable Rust, Node.js 22+, Python 3, Swift 6+ and curl, run from the repository root:

```sh
bash examples/rust-report/verify.sh
```

Pass an empty output directory to keep the generated routes, Swift SDK, OpenAPI document and database. [API](src/api.rs) · [Server](src/main.rs) · [Storage](src/server/mod.rs)
