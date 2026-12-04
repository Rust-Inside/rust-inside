# Rust Inside

[한국어](README.ko.md)

Write business logic, authentication and storage in Rust. Rust Inside turns public functions into HTTP routes and client SDKs.

```rust
#[rust_inside::server]
pub fn report(context: RpcContext, target_id: String, reason: ReportReason)
    -> Result<ReportReceipt, StatusCode>
```

Install a sample SDK to call `canReport(viewerId, authorId)` locally and submit a report with `report`. Swift, Kotlin, Dart and web clients bundle the server’s Rust eligibility rule. On `POST /rpc/report`, the server checks the current author before saving. [Runnable report example](examples/rust-report/README.md) · [Sample Rust service and SDKs](https://github.com/Rust-Inside/sample-rust-core)

The release workflow builds the Linux executable and OpenAPI spec from a version tag and publishes Swift, Kotlin, Dart and web SDKs to their repositories. Deploy the executable from the service release. [Setup and releases](docs/usage.md) · [Service template](templates/core) · [MIT license](LICENSE)
