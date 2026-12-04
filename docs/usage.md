# Rust API server and HTTP clients

[한국어](usage.ko.md) · [Overview](../README.md)

## Write the API in Rust

Copy the [service template](../templates/core) to a service repository. Define synchronous functions in the public `api` module with `#[rust_inside::server]`. The service owns its Axum entry point in `src/main.rs`, authentication middleware and storage.

```rust
#[rust_inside::server]
pub fn format_handle(handle: String) -> String {
    format!("@{}", handle.trim().trim_start_matches('@').to_lowercase())
}
```

With Node.js 22+, stable Rust and a sibling checkout of Rust Inside, run these commands from the service repository. Commit the lockfile for releases.

```sh
cargo generate-lockfile
node ../rust-inside/scripts/sdk/generate-rpc.mjs rust-inside.json generated
RUST_INSIDE_ROUTES="$PWD/generated/routes.rs" cargo run --locked
```

From another terminal, this request returns `"@martin"`.

```sh
curl http://127.0.0.1:8080/rpc/formatHandle \
  -H 'Content-Type: application/json' -d '{"handle":" Martin "}'
```

Generate into an empty directory. Each run writes the Rust routes, a SwiftPM source package in `swift/` and an OpenAPI document. RPC supports `String`, `i32`, `i64`, fieldless enums and public records with fields of those types. Functions returning `Result<T, String>` return T on success and HTTP 500 on failure. To return a specific HTTP error, import `axum::http::StatusCode` and return `Result<T, StatusCode>`. JSON keys use Rust field names. Enum values use `SCREAMING_SNAKE_CASE`.

## Bundle a Rust rule in the SDK

To bundle a local rule, include its Rust `cdylib` in the service’s Cargo dependencies and add the following manifest field. Export a C ABI function taking two `i32` values and returning `bool`, with no Wasm imports. Install `wasm32-unknown-unknown` with `rustup target add wasm32-unknown-unknown` on the generator host. The release workflow installs the target automatically.

```json
{ "clientPolicy": { "package": "report-policy", "export": "report_can_report", "method": "canReport" } }
```

For a server that implements the file policy and binary upload endpoints, set their paths in the manifest to generate `uploadPolicy()` and `uploadAttachment` in the SDK.

```json
{ "attachments": { "policyPath": "/v1/upload-policy", "uploadPath": "/v1/reports/{parentId}/attachments" } }
```

## Authentication and persistence

For authenticated operations, declare a `RpcContext` record with public `principal: String` and `request_id: String` fields and accept it as a function parameter. Authentication middleware inserts the verified identity as `rpc::Principal`. The router generates the request ID and passes the context to Rust. Clients supply only the public arguments. Synchronous functions run on Tokio's blocking pool. [Middleware](../examples/rust-report/src/main.rs) · [SQLite persistence](../examples/rust-report/src/server/mod.rs)

To migrate a JVM or Node backend, move authentication and storage into your Rust service, set `backend` to `rust` and remove `repositories.backend`. The report example preserves the Swift call and JSON wire format.

## Build and release

Put `rust-inside.json` beside Cargo.toml. Configure repositories for the clients you distribute. An empty destination set still builds the server and API document. Use `crate` to select a workspace member's Cargo.toml. Set Cargo's `package.default-run` if that package has multiple binaries.

```json
{
  "backend": "rust",
  "api": "src/api.rs",
  "repositories": {
    "ios": "your-org/reports-ios",
    "android": "your-org/reports-android",
    "flutter": "your-org/reports-flutter",
    "web": "your-org/reports-web"
  },
  "requiredApi": { "backend": ["report"], "ios": ["report"] }
}
```

1. Copy the [release template](../templates/release.yml) to the service's `.github/workflows/release.yml` and pin the Rust Inside commit. Give each destination repository an initial commit. Set the service's `RUST_INSIDE_RELEASE_TOKEN` Actions secret to a token with Contents write access to those SDK repositories.
2. Select **Release Rust service → Run workflow** for a dry run and download the `rust-service-release` artifact.
3. Push a service tag such as `v1.2.3` to publish the Linux x86-64 server executable archive and `openapi.json` on the service release and publish the corresponding client packages. Install the executable on your host and configure the service's listener, identity provider and database.

| Client | Installation |
| --- | --- |
| iOS | Add the iOS SDK repository and version in SwiftPM |
| Android | Extract the Kotlin Gradle project from the release and include it as a library in the app's Gradle build |
| Flutter | Use a Git dependency with the SDK repository, `ref: v1.2.3` and `path: flutter` |
| Web | Download the release tarball and run `npm install ./reports-web-1.2.3.tgz` |

Browser clients can use a same-origin base URL. If the app and server use different origins, configure CORS for the app origin, JSON content type and authorization header on the Rust server.

To package locally, run `install-openapi-generator.sh` with a destination JAR path, set `OPENAPI_GENERATOR_JAR` to that path, then run `node scripts/sdk/rpc-packages.mjs <generated> <artifacts> 1.2.3`. Packaging requires Java 17+, npm and Python 3.

## Existing embedded libraries

Projects that embed Rust in client applications can use the [native bindings workflow](../.github/workflows/release-sdk.yml) or the [iOS-only workflow](../templates/release-ios.yml). The following types and platform selectors apply to embedded libraries.

### Choose which platforms can call a function

A supported public API in the `api` module is available to every configured SDK by default. To publish a selection of existing synchronous functions, list their paths, arguments, and return types in `exports`.

```rust
// src/api.rs
pub fn api_version() -> u32 { 1 }

#[rust_inside::app]
pub mod profile {
    pub fn avatar_size() -> u32 { 48 }

    #[rust_inside::web]
    pub fn share_path(handle: String) -> String { format!("/users/{handle}") }
}
```

`apiVersion()` goes to every configured SDK. The `app` attribute exposes `avatarSize()` on iOS, Android, and Flutter. The `web` attribute limits `sharePath(handle)` to the browser.

To use these attributes, add the macro dependency to the library's `Cargo.toml`. Cargo fetches it from the public Rust Inside repository. [Attribute macros](../annotations)

```toml
[dependencies]
rust_inside = { package = "rust-inside-annotations", git = "https://github.com/Rust-Inside/rust-inside.git" }
```

Apply `app`, `ios`, `android`, `flutter`, `web`, or `server` to a function, module, client `impl`, or public trait. Use both `app` and `web` on a declaration to expose it to mobile and web SDKs. For an `exports` entry, set `"platforms": ["app", "web"]`.

For a client, put the public struct, its `pub fn new(...) -> Self` constructor, and its async methods in the same module. The sample's `pub async fn get_me(&self) -> Result<Me, String>` returns a record with public fields. A platform SDK includes the constructor when it exposes at least one client method.

Synchronous function arguments and return values, client method arguments, and record fields support `bool`, 8- to 64-bit integers, `f32`, `f64`, `String`, `Vec<u8>`, `Vec<u32>`, and `Vec<String>`. Synchronous functions can also return `()`.

<a id="ios용-swift-패키지만-배포하기"></a>

### Publish a Swift package for iOS only

The iOS workflow publishes the Swift source and XCFramework at the same tag. For a private SDK repository, SwiftPM needs Git read access.

For an existing UniFFI API, point the manifest to its crate. This example uses a thermometer library.

```json
{
  "backend": "rust",
  "uniffi": { "crate": "mobile-api/Cargo.toml" },
  "repositories": { "ios": "my-team/thermometer-ios-sdk" }
}
```

The crate must produce a `staticlib`. Rust Inside generates Swift bindings with the UniFFI version in the Cargo lockfile, using the crate's configured module name and function signatures. The same workflow also accepts libraries that use `api` or `exports`.

Copy the iOS workflow into the core repository and pin a Rust Inside commit. Create a write-enabled deploy key for the SDK repository and save the private key as `RUST_INSIDE_IOS_PUBLISH_KEY` in the core repository's Actions secrets. The built-in GitHub token reads the public tools. For a private copy of Rust Inside, change the checkout's `repository` and set `RUST_INSIDE_TOOLS_SSH_KEY` to its read key.

Push a `vX.Y.Z` tag to test the core, build and link-check the Swift package, and publish the same tag to the SDK repository. The package includes binaries for iOS 18+ devices and arm64 and x86_64 simulators. [iOS workflow template](../templates/release-ios.yml)

<a id="첫-배포-설정"></a>
