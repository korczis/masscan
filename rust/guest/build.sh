#!/bin/sh
# Builds the Rhai guest (rust/extend/src/rhai-guest.wasm) and the handler packet-meta
# (handlers/packet-meta/handler.wasm) for wasm32-unknown-unknown, the same bytes on every machine.
#   build.sh          writes both files
#   build.sh --check  writes nothing and fails when a committed file differs from a fresh build
# Needs: rustup target add wasm32-unknown-unknown --toolchain "$(the channel of rust-toolchain.toml)"
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
cd "$here"

target="$root/rust/target/guest"
out="$target/wasm32-unknown-unknown/release"
cargo_home=${CARGO_HOME:-$HOME/.cargo}
sysroot=$(rustc --print sysroot)

# Paths of this machine are replaced, so the binary names none of them. Later prefixes win.
RUSTFLAGS="--remap-path-prefix=$HOME=/home --remap-path-prefix=$cargo_home=/cargo"
RUSTFLAGS="$RUSTFLAGS --remap-path-prefix=$sysroot=/rustc --remap-path-prefix=$root=/masscan"
# Each dependency by its own name, wherever this machine keeps its registry.
for dir in $(cargo metadata --format-version 1 --locked | tr ',' '\n' \
  | sed -n 's/^"manifest_path":"\(.*\)\/Cargo.toml"$/\1/p'); do
  case $dir in
    "$root"/*) ;;
    *) RUSTFLAGS="$RUSTFLAGS --remap-path-prefix=$dir=/cargo/${dir##*/}" ;;
  esac
done
# Rhai and ahash take random seeds at compile time unless they are given; fixed ones keep the build
# reproducible. The guest's tables only ever hold what one bounded handler makes.
export RUSTFLAGS CARGO_TARGET_DIR="$target" CARGO_INCREMENTAL=0
export CONST_RANDOM_SEED=masscan-guest RHAI_HASHING_SEED="[1,2,3,4]"
# The release profile of Cargo.toml, again: a profile in a cargo config file (a user's
# ~/.cargo/config.toml, or any .cargo/config.toml above the checkout) outranks the manifest's, and
# changed these bytes once (opt-level 3 and thin LTO instead of "s" and fat). The environment
# outranks every config file, so no machine's settings reach the build.
export CARGO_PROFILE_RELEASE_OPT_LEVEL=s CARGO_PROFILE_RELEASE_LTO=fat
export CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 CARGO_PROFILE_RELEASE_PANIC=abort
export CARGO_PROFILE_RELEASE_STRIP=true CARGO_PROFILE_RELEASE_DEBUG=false
export CARGO_PROFILE_RELEASE_DEBUG_ASSERTIONS=false CARGO_PROFILE_RELEASE_OVERFLOW_CHECKS=false
export CARGO_PROFILE_RELEASE_INCREMENTAL=false
unset RUSTC_WRAPPER CARGO_BUILD_RUSTC_WRAPPER || true

cargo build --locked --release --target wasm32-unknown-unknown --lib --example packet-meta -j 6 \
  --quiet

status=0
while read -r built committed; do
  if grep -q -a -e "$HOME" -e "$root" -e "$cargo_home" "$out/$built"; then
    echo "build.sh: $built names a path of this machine" >&2
    exit 1
  fi
  if [ "${1:-}" = "--check" ]; then
    if ! cmp -s "$out/$built" "$root/$committed"; then
      echo "build.sh: $committed differs from a fresh build; run rust/guest/build.sh" >&2
      status=1
    fi
  else
    cp "$out/$built" "$root/$committed"
    echo "$committed: $(wc -c < "$root/$committed" | tr -d ' ') bytes"
  fi
done <<EOF
rhai_guest.wasm rust/extend/src/rhai-guest.wasm
examples/packet_meta.wasm handlers/packet-meta/handler.wasm
EOF
exit $status
