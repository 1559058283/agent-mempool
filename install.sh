#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
if [[ $(uname -s) != Darwin ]] || (( $(sw_vers -productVersion | cut -d. -f1) < 15 )); then
  echo '胶囊需要 macOS 15 或更高版本。其他系统可按 README 单独构建 CLI。' >&2; exit 1
fi
if ! xcrun --find swiftc >/dev/null 2>&1; then
  echo '请先安装 Apple 命令行工具，执行 xcode-select --install' >&2; exit 1
fi
if ! command -v npm >/dev/null || ! node -e 'process.exit(+process.versions.node.split(".")[0]>=20?0:1)'; then
  echo '需要 Node.js 20+ 和 npm，推荐 Node.js 24。' >&2; exit 1
fi
app="$HOME/Applications/Mempool Community.app"
data="$HOME/.agent-mempool-community"
if [[ ( -e "$app" && ${1:-} != --upgrade ) || -L "$app" || -L "$data" ]]; then
  echo '安装位置已存在或数据目录为符号链接。请检查 README 的更新步骤。' >&2; exit 1
fi
mkdir -p "$HOME/Applications" "$data"
echo '1/3  安装锁定的依赖，编译本地 CLI'
npm ci --ignore-scripts --no-audit --no-fund
npm run build
echo '2/3  编译原生胶囊，首次构建可能需要几分钟'
npm run menubar:build
echo '3/3  安装到当前用户的应用程序目录'
stage=$(mktemp -d "$HOME/Applications/.mempool.XXXXXXXX")
bin="$stage/Contents/MacOS"
res="$stage/Contents/Resources"
mkdir -p "$bin" "$res/node_modules"
cp macos/.build/MempoolPopover "$bin/"
cp macos/Mempool.icns "$res/"
cp -R dist config integrations package.json macos/Codex-Pacer-LICENSE.txt "$res/"
cp -R node_modules/yaml "$res/node_modules/"
node -p 'process.execPath' > "$res/node-path"
cp scripts/update.sh "$res/"
cp scripts/launch.sh "$bin/mempool"
chmod 700 "$bin/mempool" "$bin/MempoolPopover"
cat > "$stage/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>NSLocalNetworkUsageDescription</key><string>仅在主动搜索时发现附近的胶囊，核对后绑定同事。</string>
<key>NSBonjourServices</key><array><string>_mp-near._tcp</string></array>
<key>CFBundleIdentifier</key><string>org.mempool.community</string>
<key>CFBundleIconFile</key><string>Mempool.icns</string>
<key>CFBundleName</key><string>Mempool Community</string>
<key>CFBundleExecutable</key><string>MempoolPopover</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
version=$(node -p 'require("./package.json").version')
plutil -replace CFBundleShortVersionString -string "$version" "$stage/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$version" "$stage/Contents/Info.plist"
plutil -lint "$stage/Contents/Info.plist"
codesign --force --deep --sign - "$stage"
"$bin/mempool" --cli --help >/dev/null
if [[ ${1:-} == --upgrade && -e "$app" ]]; then
  node scripts/detach-legacy-skill.mjs
  source scripts/swap.sh
  swap_app "$app" "$stage"
  exit 0
fi
mv -n "$stage" "$app"
[[ ! -e "$stage" ]] || exit 1
if [[ ! -e "$data/plugins" && ! -L "$data/plugins" ]]; then
  printf '%s\n' 'collaboration' > "$data/plugins"
fi
echo "已安装。CLI 入口为 $app/Contents/MacOS/mempool --cli"
if [[ ${1:-} != --no-start ]]; then open "$app"; fi
