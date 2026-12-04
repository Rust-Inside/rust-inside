# Rust service template

Copy this directory into your service repository. `src/api.rs` defines `POST /rpc/formatHandle`. `src/main.rs` starts the generated Axum router.

Clone Rust Inside beside your service, then run these commands from the service directory.

```sh
cargo generate-lockfile
node ../rust-inside/scripts/sdk/generate-rpc.mjs rust-inside.json generated
RUST_INSIDE_ROUTES="$PWD/generated/routes.rs" cargo run --locked
```

Commit Cargo.lock. To publish HTTP clients, set the SDK repositories in `rust-inside.json` and copy `templates/release.yml` from Rust Inside into your service's GitHub workflows.
