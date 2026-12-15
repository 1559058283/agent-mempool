import {test} from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
function checkSwift(t,source) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hud-layout-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=path.join(dir,'check.swift')
  fs.writeFileSync(file,'import AppKit\n'+source)
  const bin=path.join(dir,'check')
  execFileSync('/usr/bin/swiftc',[...(source.includes('checkReadings()')?['-parse-as-library']:[]),file,'-o',bin],{stdio:'pipe'})
  execFileSync(bin,[],{stdio:'pipe'})
}
const text=fs.readFileSync(new URL('../macos/MempoolPopover.swift',import.meta.url),'utf8')
const section=(start,end)=>text.slice(text.indexOf(start),text.indexOf(end))
const darwin={skip:process.platform!=='darwin'}

test('HUD placement on each edge, compact/alert/expanded size and translated secondary displays',darwin,t=>{
  checkSwift(t,section('private let expandedHUDSize','private enum HUDTab:')+
    section('private struct IslandPlacement:','private struct HUDMorph {')+`
for bounds in [CGRect(x:0,y:25,width:1280,height:700),CGRect(x:-1920,y:-210,width:1920,height:1040),CGRect(x:0,y:0,width:480,height:460)] {
    for edge:IslandPlacement.Edge in [.left,.right,.bottom,.top,.free] {
        for x in [0.0,0.25,0.5,1.0] {
            for y in [0.0,0.5,1.0] {
                let p=IslandPlacement(edge:edge,x:x,y:y)
                let bar=p.vertical ? CGSize(width:32,height:161) : CGSize(width:248,height:34)
                let start=p.frame(in:bounds,barSize:bar,panel:nil)
                for size in [CGSize(width:580,height:112),expandedHUDSize] {
                    let frame=p.frame(in:bounds,barSize:bar,panel:size)
                    assert(bounds.contains(frame) && frame.intersects(start))
                    if edge == .left {assert(frame.minX==bounds.minX)}
                    if edge == .right {assert(frame.maxX==bounds.maxX)}
                    if edge == .bottom {assert(frame.minY==bounds.minY)}
                    if edge == .top {assert(frame.maxY==bounds.maxY)}
                }
            }
        }
    }
    func left(_ gap:CGFloat,_ previous:IslandPlacement.Edge)->Bool {
        IslandPlacement.snapEdge(visible:bounds,bar:CGRect(x:bounds.minX+gap,y:bounds.midY,width:248,height:34),previous:previous) == .left
    }
    assert(left(16,.free) && !left(17,.free) && left(24,.left) && !left(25,.left))
}
`)
})

test('HUD morph follows timestamps across refresh rates, frame skips and reversals',darwin,t=>{
  checkSwift(t,section('private struct HUDMorph {','private struct SavedPlacement:')+`
let bar = CGRect(x:-32,y:110,width:32,height:161)
let panel = CGRect(x:-460,y:-55,width:460,height:580)
for scale: CGFloat in [1,2] {
    let motion = HUDMorph(from:bar,to:panel,start:10,duration:0.31,scale:scale)
    assert(motion.frame(at:9.99) == bar)
    for rate in [60,120] {
        var last = bar
        for tick in 0...rate/3 {
            let frame = motion.frame(at:10 + Double(tick)/Double(rate))
            assert(frame.maxX == bar.maxX && frame.width >= last.width && frame.height >= last.height)
            assert((frame.minY * scale).rounded() == frame.minY * scale)
            last = frame
        }
        assert(last == panel)
    }
    let mid = motion.frame(at:10.155)
    assert(abs(mid.width - (bar.width + (panel.width - bar.width) * 0.875)) <= 0.5/scale)
    let reverse = HUDMorph(from:mid,to:bar,start:10.155,duration:0.23,scale:scale)
    assert(reverse.frame(at:10.155) == mid && reverse.frame(at:10.5) == bar)
}
`)
})

test('HUD meter ignores repeated and malformed responses and preserves balance history',darwin,t=>{
  checkSwift(t,'import Observation\n'+section('private struct ChildProgress:', '    var tint: Color')+'}\n'+
    section('private struct FlowState:', 'private struct Transfer:')+`
func checkReadings() {
    var decoder = MeterDecoder()
    let first = Data(#"{"today_usage":{},"active_progress":{"clients":[],"dream":false}}"#.utf8)
    let changed = Data(#"{"today_usage":{},"active_progress":{"clients":[],"dream":true}}"#.utf8)
    assert(decoder.changedReading(first)?.active_progress.dream == false)
    assert(decoder.changedReading(first) == nil)
    assert(decoder.changedReading(Data("null".utf8)) == nil)
    assert(decoder.changedReading(changed)?.active_progress.dream == true)
    assert(decoder.changedReading(first)?.active_progress.dream == false)

    let now = Calendar.current.startOfDay(for: Date()).addingTimeInterval(36000)
    let stamp = now.timeIntervalSinceReferenceDate
    let data = try! JSONSerialization.data(withJSONObject: ["samples":[
        ["at": stamp-300, "total": 21.5], ["at": stamp, "total": 20.0]]])
    let reading = WalletReading(data, now:now)
    let live = LiveReadings()
    let changedWallet = DispatchSemaphore(value:0)
    _ = withObservationTracking { live.wallet.latest } onChange: { changedWallet.signal() }
    live.meter = decoder.changedReading(changed)
    assert(changedWallet.wait(timeout:.now()) == .timedOut)
    live.wallet = reading
    assert(changedWallet.wait(timeout:.now()) == .success)
    assert(reading.latest?.total == 20 && reading.hourly.reduce(0,+) == 1.5)
    assert(reading.latest?.isStale(at:now.addingTimeInterval(601)) == true)
    assert(WalletReading(data, now:now.addingTimeInterval(86400)).hourly.reduce(0,+) == 0)
    assert(WalletReading(Data(count:65537)) == WalletReading(nil))
}
@main struct Runner { static func main() { checkReadings() } }
`)
})
