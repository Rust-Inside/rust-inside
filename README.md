# Rust Inside

[한국어](README.ko.md)

Run business logic, authentication and persistence in one Rust API server. Rust Inside generates HTTP routes and client SDKs from public Rust functions.

```rust
#[rust_inside::server]
pub fn report(context: RpcContext, target_id: String, reason: ReportReason)
    -> Result<ReportReceipt, String>
```

Calling `try await client.report("post-42", .spam)` from Swift sends `POST /rpc/report` to the Rust server. The server authenticates the caller, stores the report and returns a receipt. [Runnable report example](examples/rust-report/README.md) · [Sample Rust service and SDKs](https://github.com/Rust-Inside/sample-rust-core)

A version tag builds a Linux server executable and its OpenAPI document and publishes Swift, Kotlin, Dart and web packages to the configured SDK repositories. Deploy the executable from the service repository's release to your host. [Setup and releases](docs/usage.md) · [Service template](templates/core) · [MIT license](LICENSE)
