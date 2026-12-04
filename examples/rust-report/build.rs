use std::{env, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-env-changed=RUST_INSIDE_ROUTES");
    if env::var_os("RUST_INSIDE_ROUTES").is_none() {
        let routes = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("src/generated/routes.rs");
        println!("cargo:rustc-env=RUST_INSIDE_ROUTES={}", routes.display());
    }
}
