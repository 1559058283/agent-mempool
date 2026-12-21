#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
{
echo 'import AppKit'
sed -n '/^private final class HUDTrackingView: NSView {/,/^    var hover:/p' macos/MempoolPopover.swift
cat <<'SWIFT'
}
final class Drag:NSObject,NSDraggingInfo {
    var springLoadingHighlight:NSSpringLoadingHighlight {.none}
    func resetSpringLoading() {}
    let draggingPasteboard=NSPasteboard.withUniqueName()
    var draggingDestinationWindow:NSWindow? {nil}
    var draggingSourceOperationMask:NSDragOperation {.copy}
    var draggingLocation:NSPoint {.zero}
    var draggedImageLocation:NSPoint {.zero}
    var draggedImage:NSImage? {nil}
    var draggingSource:Any? {nil}
    var draggingSequenceNumber:Int {1}
    func slideDraggedImage(to screenPoint:NSPoint) {}
    var draggingFormation:NSDraggingFormation = .default
    var animatesToDestination=false
    var numberOfValidItemsForDrop=0
    func enumerateDraggingItems(options:NSDraggingItemEnumerationOptions,for view:NSView?,classes classArray:[AnyClass],searchOptions:[NSPasteboard.ReadingOptionKey:Any]=[:],using block:(NSDraggingItem,Int,UnsafeMutablePointer<ObjCBool>)->Void) {}
}
@main struct Check {
    @MainActor static func main(){
        _=NSApplication.shared
        let target=HUDTrackingView(), drag=Drag()
        let board=drag.draggingPasteboard
        defer {board.releaseGlobally()}
        let url=URL(fileURLWithPath:"/tmp/测试 file.txt")
        var selected:[URL]=[]
        target.selectFile={ selected.append($0);return true }
        precondition(!target.performDragOperation(drag))
        board.writeObjects([url as NSURL])
        precondition(target.draggingEntered(drag) == .copy && target.performDragOperation(drag))
        board.clearContents()
        board.writeObjects([url as NSURL,URL(fileURLWithPath:"/tmp/two") as NSURL])
        precondition(!target.performDragOperation(drag) && selected == [url])
        print("NSDraggingInfo: single file staged; empty and multiple items ignored")
    }
}
SWIFT
} > "$tmp/main.swift"
swiftc -parse-as-library "$tmp/main.swift" -o "$tmp/drop"
"$tmp/drop"
