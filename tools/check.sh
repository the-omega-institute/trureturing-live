#!/bin/sh
set -eu
cargo fmt --all --check
cargo clippy --locked --all-targets --all-features -- -D warnings
cargo test --locked
cargo test --locked --manifest-path vendor/live-harness/Cargo.toml
node --check site/assets/app.mjs
npm test
