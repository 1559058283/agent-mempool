import {test} from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
test('HUD placement on each edge, compact/alert/expanded size and translated secondary displays',{skip:process.platform!=='darwin'},t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hud-layout-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=path.join(dir,'check.swift')
  const text=fs.readFileSync(new URL('../macos/MempoolPopover.swift',import.meta.url),'utf8')
  fs.writeFileSync(file,'import AppKit\n'+text.slice(text.indexOf('private struct IslandPlacement:'),text.indexOf('private struct SavedPlacement:'))+`
for bounds in [CGRect(x:0,y:25,width:1280,height:700),CGRect(x:-1920,y:-210,width:1920,height:1040),CGRect(x:0,y:0,width:480,height:460)] {
    for edge:IslandPlacement.Edge in [.left,.right,.bottom,.top,.free] {
        for x in [0.0,0.25,0.5,1.0] {
            for y in [0.0,0.5,1.0] {
                let p=IslandPlacement(edge:edge,x:x,y:y)
                let bar=p.vertical ? CGSize(width:32,height:161) : CGSize(width:248,height:34)
                let start=p.frame(in:bounds,barSize:bar,panel:nil)
                for size in [CGSize(width:580,height:112),CGSize(width:460,height:580),CGSize(width:425,height:248)] {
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
  execFileSync('/usr/bin/swift',[file],{stdio:'pipe'})
})
