#!/bin/sh
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
out="$root/macos/.build"
mkdir -p "$out"
# Use the toolchain module cache across release directories.
build_menubar() {
  /usr/bin/swiftc "$@" -parse-as-library -O "$root/macos/DesignTokens.swift" "$root/macos/CapsuleKit.swift" "$root/macos/Options.swift" "$root/macos/PanelStream.swift" "$root/macos/TaskInbox.swift" "$root/macos/TeamNodes.swift" "$root/macos/RouteSettings.swift" "$root/macos/Workbench.swift" "$root/macos/MempoolPopover.swift" -o "$out/MempoolPopover"
}
# Some standalone macOS 27 Command Line Tools lack the SwiftUI @State macro.
# Respect explicit SDK choices and leave full Xcode builds alone.
tools=/Library/Developer/CommandLineTools
compat_sdk="$tools/SDKs/MacOSX26.sdk"
if [ -z "${SDKROOT:-}" ] && [ -z "${DEVELOPER_DIR:-}" ] && [ -d "$compat_sdk" ] &&
   [ "$(xcode-select -p)" = "$tools" ] && [ "$(xcrun --show-sdk-version | cut -d. -f1)" = 27 ] &&
   [ ! -f "$tools/usr/lib/swift/host/plugins/libSwiftUIMacros.dylib" ]; then
  build_menubar -sdk "$compat_sdk" -target "$(uname -m)-apple-macosx15.0"
else
  build_menubar
fi
if [ "${1:-}" = "--run" ]; then
  export MEMPOOL_NODE="$(command -v node)"
  export MEMPOOL_CLI="$root/dist/cli.js"
  shift
  exec "$out/MempoolPopover" "$@"
fi
printf '%s\n' "$out/MempoolPopover"
