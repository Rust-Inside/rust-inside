#!/usr/bin/env bash
set -euo pipefail
platform="${1:?Pass apple, native, or web}"
dest="${2:?Pass an output directory}"
policy="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$dest"
dest="$(cd "$dest" && pwd)"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
build() {
  cargo build --manifest-path "$policy/Cargo.toml" --locked --release --target "$1" --target-dir "$stage/target"
}
case "$platform" in
  apple)
    host="$(rustc --print host-tuple)"
    rustup target add aarch64-apple-ios aarch64-apple-ios-sim
    export IPHONEOS_DEPLOYMENT_TARGET=18.0 MACOSX_DEPLOYMENT_TARGET=14.0
    libraries=()
    for target in "$host" aarch64-apple-ios aarch64-apple-ios-sim; do
      build "$target"
      libraries+=(-library "$stage/target/$target/release/libreport_policy.a" -headers "$policy/include")
    done
    xcodebuild -create-xcframework "${libraries[@]}" -output "$stage/ReportPolicy.xcframework"
    rm -rf "$dest/ReportPolicy.xcframework"
    mv "$stage/ReportPolicy.xcframework" "$dest/"
    ;;
  native)
    host="$(rustc --print host-tuple)"
    build "$host"
    case "$host" in
      *-darwin) lib=libreport_policy.dylib ;;
      *-linux-*) lib=libreport_policy.so ;;
      *) echo "The native CLI example supports macOS and Linux" >&2; exit 2 ;;
    esac
    cp "$stage/target/$host/release/$lib" "$dest/"
    ;;
  web)
    rustup target add wasm32-unknown-unknown
    build wasm32-unknown-unknown
    cp "$stage/target/wasm32-unknown-unknown/release/report_policy.wasm" "$dest/"
    ;;
  *) echo "Pass apple, native, or web" >&2; exit 2 ;;
esac
