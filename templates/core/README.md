# Rust service template

Copy this directory to a service repository. The Rust function in `src/api.rs` handles `POST /rpc/formatHandle`; `src/main.rs` runs the generated Axum router. Set your SDK repositories in `rust-inside.json` to publish HTTP clients.

With Rust Inside checked out beside your service, run from the service directory:

```sh
cargo generate-lockfile
node ../rust-inside/scripts/sdk/generate-rpc.mjs rust-inside.json generated
RUST_INSIDE_ROUTES="$PWD/generated/routes.rs" cargo run --locked
```

Commit Cargo.lock and install the release workflow from the Rust Inside repository's `templates/release.yml`.
