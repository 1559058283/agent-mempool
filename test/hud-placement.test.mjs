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

test('HUD spring reserves all frames and reverses from the presented shape on every edge',darwin,t=>{
  checkSwift(t,section('private let expandedHUDSize','private enum HUDTab:')+
    section('private let compactHUDSize', 'private struct Meter:').split('\n')[0]+'\n'+
    fs.readFileSync(new URL('../macos/DesignTokens.swift',import.meta.url),'utf8').split('\n').find(x=>x.includes('static let sm:')).replace('static let','enum Design { static let')+' }\n'+
    section('private struct IslandPlacement:', '// Codex Pacer v4.10.0, IslandView')+`
func checkMotion() {
    let bounds = CGRect(x:-1920, y:-210, width:1920, height:1040)
    for edge:IslandPlacement.Edge in [.free, .left, .right, .top, .bottom] {
        for x in [0.0, 0.5, 1.0] {
            for y in [0.0, 0.5, 1.0] {
                let p = IslandPlacement(edge:edge, x:x, y:y)
                let size = p.vertical ? CGSize(width:32,height:161) : CGSize(width:248,height:34)
                let bar = p.frame(in:bounds,barSize:size,panel:nil)
                let panel = p.frame(in:bounds,barSize:size,panel:expandedHUDSize)
                let receipt = p.frame(in:bounds,barSize:size,panel:CGSize(width:580,height:112))
                for (start, end) in [(bar,panel), (bar,receipt), (receipt,panel), (panel,bar)] {
                    let motion = HUDMorph(from:start, to:end, within:bounds)
                    assert(motion.frames.first == start && motion.frames.last == end)
                    assert(motion.duration >= 0.4 && motion.duration < 0.75)
                    // Expanding may pass the target by at most 1% of its travel.
                    // The contracting axis must stop without bouncing back.
                    for (a,b) in zip(motion.frames, motion.frames.dropFirst()) {
                        if end.width < start.width { assert(b.width <= a.width + 0.001) }
                        if end.height < start.height { assert(b.height <= a.height + 0.001) }
                        assert(b.width <= max(start.width,end.width) + abs(start.width-end.width)*0.01 + 0.001)
                        assert(b.height <= max(start.height,end.height) + abs(start.height-end.height)*0.01 + 0.001)
                    }
                    assert(bounds.contains(motion.envelope))
                    for frame in motion.frames {
                        assert(motion.envelope.contains(frame) && !frame.isEmpty)
                        if edge == .top { assert(frame.maxY == bounds.maxY) }
                        if edge == .bottom { assert(frame.minY == bounds.minY) }
                        if edge == .left { assert(frame.minX == bounds.minX) }
                        if edge == .right { assert(frame.maxX == bounds.maxX) }
                    }
                    let middle = motion.frames[12]
                    let reverse = HUDMorph(from:middle, to:start, within:bounds)
                    assert(reverse.frames.first == middle && reverse.frames.last == start)
                }
            }
        }
    }
    let bar = CGRect(x:-900,y:700,width:248,height:34)
    let panel = CGRect(x:-1006,y:154,width:460,height:580)
    let open = HUDMorph(from:bar,to:panel,within:bounds)
    assert((4...6).contains(open.frames[1].height - bar.height))
    assert(open.frames[2].height - bar.height > 2 * (open.frames[1].height - bar.height))
    assert(open.envelope.height > panel.height && open.envelope.height <= panel.height + 12)
    let close = HUDMorph(from:panel,to:bar,within:bounds)
    assert(zip(close.frames,close.frames.dropFirst()).allSatisfy { $0.width >= $1.width && $0.height >= $1.height })
    for frame in open.frames {
        let path = IslandOutline.path(in:frame,edge:.top)
        assert(path.boundingBoxOfPath == frame)
        assert(path.contains(CGPoint(x:frame.minX+1,y:frame.maxY-1)))
        assert(!path.contains(CGPoint(x:frame.minX+1,y:frame.minY+1)))
        var curves = 0
        path.applyWithBlock { if $0.pointee.type == .addCurveToPoint { curves += 1 } }
        assert(curves == 4)
    }
}
checkMotion()
`)
})

test('HUD meter ignores repeated and malformed responses and preserves balance history',darwin,t=>{
  checkSwift(t,'import Observation\n'+section('private struct ChildProgress:', '    var tint: Color')+'}\n'+
    fs.readFileSync(new URL('../macos/PanelStream.swift',import.meta.url),'utf8')+
    section('private struct FlowState:', 'private struct Transfer:')+`
func checkReadings() {
    var wait = PanelWait()
    precondition(!wait.expired(at:9999,cold:true,failures:0))
    wait.meter = 100
    precondition(!wait.expired(at:119.999,cold:false,failures:0))
    precondition(wait.expired(at:120,cold:false,failures:0))
    precondition(!wait.expired(at:120,cold:true,failures:0))
    precondition(!wait.expired(at:139,cold:false,failures:1))
    precondition(wait.expired(at:140,cold:false,failures:1))
    wait.library = 101
    precondition(!wait.expired(at:144,cold:false,failures:0))
    wait.meter = nil
    precondition(wait.expired(at:146,cold:false,failures:0))
    precondition(!wait.expired(at:220,cold:false,failures:9))
    precondition(wait.expired(at:221,cold:false,failures:9))
    wait.library = nil
    precondition(!wait.expired(at:7200,cold:false,failures:0))
    var stream = PanelStream<Meter>()
    func decodeMeter(_ bytes:Data)->Meter? {
        var result:Meter?
        stream.consume(bytes + Data([10])) { if case .meter(let value) = $0 {result=value} }
        return result
    }
    let wire = Data("7\\nlibrary\\t知识\\nsessions-changed\\n7\\nnull\\nbad\\n9\\n10".utf8)
    for offset in 0...wire.count {
        var test = PanelStream<Int>()
        var log: [String] = []
        func append(_ e:PanelStream<Int>.Event) {
            switch e {
            case .library(let d): log.append(String(decoding:d,as:UTF8.self))
            case .sessionsChanged: log.append("changed")
            case .meter(let n): log.append(n.map(String.init) ?? "-")
            }
        }
        test.consume(wire.prefix(offset),receive:append)
        test.consume(wire.dropFirst(offset),receive:append)
        assert(log == ["7","知识","changed","-","-","-","9"])
        test.consume(Data([10]),receive:append)
        assert(log.last == "10")
    }
    let first = Data(#"{"today_usage":{},"active_progress":{"clients":[],"dream":false}}"#.utf8)
    let changed = Data(#"{"today_usage":{},"active_progress":{"clients":[],"dream":true}}"#.utf8)
    assert(decodeMeter(first)?.active_progress.dream == false)
    assert(decodeMeter(first) == nil)
    assert(decodeMeter(Data("null".utf8)) == nil)
    assert(decodeMeter(changed)?.active_progress.dream == true)
    assert(decodeMeter(first)?.active_progress.dream == false)

    let observed = Date(timeIntervalSince1970:1_800_000_000)
    let agy = AntigravityQuota(observed_at:observed.timeIntervalSince1970*1000,buckets:[
        .init(id:"gemini",name:"Gemini",windows:[
            .init(minutes:300,remaining:0,resets_at:observed.timeIntervalSince1970+60)]),
        .init(id:"3p",name:"Claude / GPT",windows:[
            .init(minutes:300,remaining:100,resets_at:nil)])])
    assert(agy.fresh(at:observed)?.buckets.count == 2)
    assert(agy.fresh(at:observed.addingTimeInterval(60))?.buckets.map { $0.id } == ["3p"])
    assert(agy.fresh(at:observed.addingTimeInterval(900)) == nil)

    let now = Calendar.current.startOfDay(for: Date()).addingTimeInterval(36000)
    let stamp = now.timeIntervalSinceReferenceDate
    let data = try! JSONSerialization.data(withJSONObject: ["samples":[
        ["at": stamp-300, "total": 21.5], ["at": stamp, "total": 20.0]]])
    let reading = WalletReading(data, now:now)
    let live = LiveReadings()
    let changedWallet = DispatchSemaphore(value:0)
    _ = withObservationTracking { live.wallet.latest } onChange: { changedWallet.signal() }
    live.meter = decodeMeter(changed)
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

test('Mac checks GitHub tags against the numeric bundle version and separates local builds',darwin,t=>{
  const compare=section('    var version:String','    func checkUpdate(')
    .replace('Bundle.main.infoDictionary?["CFBundleShortVersionString"]','bundleVersion')
  checkSwift(t,`
    final class Probe {
        var bundleVersion: Any? = "0.8.3"
        var release="",updateStatus=""
        ${compare}
        func check() {
            for tag in ["v0.8.4","v0.8.10","v0.10.0","v1.0.0"] {
                showRelease(tag,cached:true)
                guard release == tag, updateStatus.contains("上次检查") else { exit(10) }
            }
            for tag in ["v0.8.3","v0.7.11"] {
                release="v1.0.0"
                showRelease(tag)
                guard release.isEmpty, updateStatus == "已是最新版本" else { exit(11) }
            }
            bundleVersion=nil
            showRelease("v1.0.0")
            guard release.isEmpty, updateStatus.contains("v1.0.0") else { exit(12) }
        }
    }
    Probe().check()
  `)
})
