set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
{
echo 'import SwiftUI
import AppKit
let dreamPrefs=UserDefaults.standard
private class HUDPanel:NSPanel {}'
sed -n '/^func adaptive(/,/^}/p; /^struct BlackGlass:/,/^}/p; /^struct InteractivePillButtonStyle:/,/^}/p; /^struct ReceivedItem {/,/^}/p' macos/MempoolPopover.swift
echo 'private extension View {'
sed -n '/^    func glass</,/^    }/p' macos/MempoolPopover.swift
echo '}
@main private final class ReceiptCheck {
    let scheme: ColorScheme? = .dark
    var fileState=""'
sed -n '/^    private var receipt:NSPanel?/,/^    }/p' macos/MempoolPopover.swift
cat <<'SWIFT'
    @MainActor static func main() throws {
        NSApplication.shared.setActivationPolicy(.accessory)
        let m=ReceiptCheck()
        m.fileResult("预览 · 发送成功",success:true)
        RunLoop.current.run(until:Date().addingTimeInterval(0.1))
        let previous=m.receipt!
        precondition(previous.isVisible && !previous.isKeyWindow)
        m.fileResult("预览 · 接收失败",success:false)
        RunLoop.current.run(until:Date().addingTimeInterval(0.1))
        precondition(!previous.isVisible && m.receipt!.isVisible)
        m.fileResult("预览 · 收到测试文件",success:true,received:true)
        let window=m.receipt!
        RunLoop.current.run(until:Date().addingTimeInterval(0.4))
        precondition(window.isVisible && !window.isKeyWindow && window.frame.size==CGSize(width:360,height:64))
        if let path=CommandLine.arguments.dropFirst().first,let v=window.contentView,let b=v.bitmapImageRepForCachingDisplay(in:v.bounds) {
            v.cacheDisplay(in:v.bounds,to:b)
            try b.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:path))
        }
        RunLoop.current.run(until:Date().addingTimeInterval(6.2))
        precondition(window.isVisible)
        RunLoop.current.run(until:Date().addingTimeInterval(8))
        precondition(!window.isVisible)
        print("Receipt replacement, size, nonactivation and expiry OK")
    }
}
SWIFT
} > "$tmp/check.swift"
swiftc -parse-as-library macos/DesignTokens.swift "$tmp/check.swift" -o "$tmp/test"
"$tmp/test" "$@"
