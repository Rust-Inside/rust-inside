# Rust Inside

[한국어](README.ko.md)

Write business logic, authentication and storage in Rust. Rust Inside turns public functions into HTTP routes and client SDKs.

```rust
#[rust_inside::server]
pub fn report(context: RpcContext, target_id: String, reason: ReportReason)
    -> Result<ReportReceipt, String>
```

Swift calls `try await client.report("post-42", .spam)`. The server receives `POST /rpc/report`, authenticates the caller, saves the report and returns a receipt. [Runnable report example](examples/rust-report/README.md) · [Sample Rust service and SDKs](https://github.com/Rust-Inside/sample-rust-core)

The release workflow builds the Linux executable and OpenAPI spec from a version tag and publishes Swift, Kotlin, Dart and web SDKs to their repositories. Deploy the executable from the service release. [Setup and releases](docs/usage.md) · [Service template](templates/core) · [MIT license](LICENSE)
