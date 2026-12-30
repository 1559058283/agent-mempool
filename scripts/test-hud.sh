#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
{
echo 'import AppKit'
sed -n '/^private final class PeerLines:/,/^}/p; /^private final class HUDPanel:/,/^}/p' macos/MempoolPopover.swift
sed -n '/^    static func requestPipe()/,/^    }/p' macos/MempoolPopover.swift | sed 's/static func/func/'
cat <<'SWIFT'
let closed = requestPipe()
try closed.fileHandleForReading.close()
do {
    try closed.fileHandleForWriting.write(contentsOf:Data("refresh".utf8))
    fatalError("expected closed pipe")
} catch { precondition((error as NSError).domain == NSCocoaErrorDomain || (error as NSError).code == Int(EPIPE)) }
print("Worker early exit OK")
_ = NSApplication.shared
private let panel = HUDPanel(contentRect:NSRect(x:100,y:100,width:460,height:580),styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
panel.isMovable = true
panel.grabStrip = { $0.y > 496 && $0.y < 529 }
var released=false
panel.moveBar = { _,end in released=end }
func send(_ kind:NSEvent.EventType,_ x:CGFloat) {
    panel.sendEvent(NSEvent.mouseEvent(with:kind,location:NSPoint(x:x,y:511),modifierFlags:[],timestamp:0,windowNumber:panel.windowNumber,context:nil,eventNumber:0,clickCount:1,pressure:1)!)
}
let x=panel.frame.minX
send(.leftMouseDown,80);send(.leftMouseDragged,110);send(.leftMouseUp,80)
precondition(panel.frame.minX==x+30 && released)
print("Expanded HUD drag OK")
let idle=Pipe(), newPair=Pipe()
let first=PeerLines.stream(idle), second=PeerLines.stream(newPair)
Task {for try await _ in first {}}
DispatchQueue.global().asyncAfter(deadline:.now()+4){exit(1)}
newPair.fileHandleForWriting.write(Data("NE".utf8))
try await Task.sleep(nanoseconds:100000000)
newPair.fileHandleForWriting.write(Data("AR ready\nREQUEST peer\n".utf8))
newPair.fileHandleForWriting.closeFile()
var lines=[String]()
for try await line in second {lines.append(line)}
precondition(lines == ["NEAR ready","REQUEST peer"])
idle.fileHandleForWriting.closeFile()
print("Concurrent peer streams OK")
SWIFT
} > "$temp/hud.swift"
swift "$temp/hud.swift"

# The mask must have a visible intermediate frame on the way back to the strip.
{
  echo 'import AppKit'
  sed -n '/^private struct HUDMorph {/,/^}/p' macos/MempoolPopover.swift
  cat <<'SWIFT'
let bounds=CGRect(x:0,y:0,width:1440,height:900)
let panel=CGRect(x:490,y:320,width:460,height:580)
for strip in [CGRect(x:596,y:866,width:248,height:34),CGRect(x:490,y:520,width:32,height:161)] {
    let frames=HUDMorph(from:panel,to:strip,within:bounds).frames
    precondition(frames.first==panel && frames.last==strip)
    precondition(frames.count>20 && frames[10].height>strip.height+80)
    precondition(zip(frames,frames.dropFirst()).allSatisfy{$0.height>=$1.height && $0.width>=$1.width})
}
print("HUD close interpolation OK")
SWIFT
} > "$temp/close.swift"
swift "$temp/close.swift"
