import {test} from 'node:test'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

test('HUD 共享确认、异步保存、权限回显与失败恢复',{skip:process.platform!=='darwin'},t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hud-share-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const id='00000000-0000-4000-8000-000000000000'
  fs.mkdirSync(path.join(dir,'colleagues'))
  const file=path.join(dir,'colleagues',id+'.json')
  fs.writeFileSync(file,JSON.stringify({id,side:'host',label:'fixture',persistent:true,until:0,secret:'a'.repeat(43),cards:[]}))
  const src=fs.readFileSync(new URL('../macos/MempoolPopover.swift',import.meta.url),'utf8')
  assert.match(src,/if !inside && .*self.model.holdingShare/)
  assert.match(src,/if inside \{ model.resumeHover\(\) \}/)
  const permissions=section('    private func sharingOption(', '    func sharingDetails(')
  assert.match(permissions,/toggleStyle\(ShareSwitchStyle\(\)\)/)
  assert.equal(permissions.match(/sharingOption\("/g)?.length,4)
  for(const action of ['setFullShare','peerScoring','backendLookup','auditConsent','engineAccess']){
    assert.ok(permissions.includes('model.'+action+'(c'), action)
  }
  assert.match(permissions,/ForEach\(localEngines/)
  assert.doesNotMatch(permissions,/\.checkbox/)

  assert.ok(src.includes("configuration.isOn ? mint : muted"))
  function section(a,b){
    const start=src.indexOf(a),end=src.indexOf(b,start)
    assert.ok(start>=0&&end>start)
    return src.slice(start,end)
  }
  const check=path.join(dir,'check.swift')
  fs.writeFileSync(check,`import AppKit
import SwiftUI
let localEngines=["local-bm25","sag2"]
struct PeerQuery:Decodable {}
struct PeerMetrics:Decodable {}
${section('private struct Colleague:','\n}')}
}
enum Tab {case collaboration}
private final class Model: ObservableObject {
  let tab=Tab.collaboration
  var peerPage=0, sendingFile=false
  var pendingFile:URL?
  var colleagues=[Colleague]()
  var success=false
  var confirm=true
  func notice(_ message:String,success:Bool=true){self.success=success}
  func refreshColleagues(){}
  func simulateResponse()->NSApplication.ModalResponse{
    precondition(holdingShare)
    return confirm ? .alertFirstButtonReturn:.alertSecondButtonReturn
  }
  ${(section('    private var shareDialogOpen','    func addCase(')+section('    func peerScoring(','    func backendLookup(')).replace(/(dialog|alert|check)\.runModal\(\)/g,'simulateResponse()')}
}
enum Mem {
  static var pending:(()->Void)?
  static func run(_ args:[String],completion:@escaping(Result<Data,Error>)->Void) {
    precondition(pending==nil)
    pending={
      pending=nil
      let p=Process()
      p.executableURL=URL(fileURLWithPath:CommandLine.arguments[1])
      p.arguments=[CommandLine.arguments[2]]+args
      p.standardOutput=FileHandle.nullDevice
      p.standardError=FileHandle.nullDevice
      try! p.run();p.waitUntilExit()
      completion(p.terminationStatus==0 ? .success(Data()):.failure(CocoaError(.fileWriteUnknown)))
    }
  }
}
_ = NSApplication.shared
private let m=Model()
m.colleagues=[try! JSONDecoder().decode(Colleague.self,from:Data(#"{"id":"${id}","side":"host","until":0,"expired":false,"notes":[],"label":"fixture"}"#.utf8))]
m.peerPage=1
m.pendingFile=URL(fileURLWithPath:"/tmp/file.txt")
precondition(m.holdingShare)
m.pendingFile=nil
precondition(!m.holdingShare)
m.confirm=false
m.auditConsent(m.colleagues[0],false)
Mem.pending!()
precondition(m.colleagues[0].auditQuestion==false)
m.auditConsent(m.colleagues[0],true)
precondition(Mem.pending==nil && m.colleagues[0].auditQuestion==false)
m.confirm=true
m.auditConsent(m.colleagues[0],true)
Mem.pending!()
precondition(m.colleagues[0].auditQuestion==true)
m.confirm=false
m.setFullShare(m.colleagues[0],enabled:true)
precondition(m.holdingShare && Mem.pending==nil && !m.colleagues[0].sharesEverything)
m.resumeHover()
precondition(!m.holdingShare)
m.confirm=true
m.setFullShare(m.colleagues[0],enabled:true)
m.setFullShare(m.colleagues[0],enabled:true)
m.resumeHover()
precondition(m.holdingShare && !m.colleagues[0].sharesEverything)
Mem.pending!()
precondition(!m.holdingShare && m.success && m.colleagues[0].sharesEverything)
m.peerScoring(m.colleagues[0],enabled:true)
Mem.pending!()
precondition(m.colleagues[0].peerZev==true)
m.engineAccess(m.colleagues[0],key:"sag2",enabled:false)
Mem.pending!()
precondition(m.colleagues[0].peerZev==false && !m.colleagues[0].enabledEngines.contains("sag2"))
m.peerScoring(m.colleagues[0],enabled:true)
Mem.pending!()
precondition(!m.success && m.colleagues[0].peerZev==false && m.savingShare.isEmpty)
m.setFullShare(m.colleagues[0],enabled:false)
Mem.pending!()
precondition(m.success && !m.colleagues[0].sharesEverything && m.holdingShare)
m.resumeHover()
precondition(!m.holdingShare)
`)
  // Use the compiler's normal SDK cache. Only the test process needs a sandbox home.
  const bin=path.join(dir,'check')
  execFileSync('/usr/bin/swiftc',[check,'-o',bin],{timeout:60000})
  execFileSync(bin,[process.execPath,fileURLToPath(new URL('../dist/cli.js',import.meta.url))],
    {env:{PATH:process.env.PATH,HOME:dir,MEMPOOL_HOME:dir},timeout:60000})
  const row=JSON.parse(fs.readFileSync(file))
  assert.equal(row.allNotes,false)
  assert.equal(row.peerZev,false)
  assert.deepEqual(row.layers,[])
})
