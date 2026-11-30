#!/bin/sh
set -eu
task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export CARGO_TARGET_DIR="${LIVE_TARGET_DIR:-${CARGO_TARGET_DIR:-$task_root/.build}}"
cargo build --locked --release --manifest-path "$task_root/Cargo.toml" --bin observatory
