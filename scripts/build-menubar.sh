#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
out="$root/macos/.build"
mkdir -p "$out"
export CLANG_MODULE_CACHE_PATH="$out/module-cache"
/usr/bin/swiftc -parse-as-library -O "$root/macos/MempoolPopover.swift" -o "$out/MempoolPopover"
if [ "${1:-}" = "--run" ]; then
  export MEMPOOL_NODE="$(command -v node)"
  export MEMPOOL_CLI="$root/dist/cli.js"
  shift
  exec "$out/MempoolPopover" "$@"
fi
printf '%s\n' "$out/MempoolPopover"
