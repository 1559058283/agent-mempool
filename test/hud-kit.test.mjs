import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'

test('HUD classifies bookmarks locally and protects shared URLs',{skip:process.platform!=='darwin'},t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kit-'))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  const source=fs.readFileSync(new URL('../macos/CapsuleKit.swift',import.meta.url),'utf8').split('struct GlassOptions')[0]
  const file=path.join(tmp,'kit.swift')
  fs.writeFileSync(file,source+`
precondition(LinkGroup.classify("告警平台","git.example.org") == .logs)
precondition(LinkGroup.classify("发布流水线","example.org") == .code)
precondition(LinkGroup.classify("周报","docs.example.org") == .docs)
precondition(LinkGroup.classify("新后台","example.org") == .console)
precondition(LinkGroup.classify("天气","mail.example.org") == .other)
precondition(LinkGroup.environment("","prodigy.example.org").isEmpty)
precondition(LinkGroup.environment("","test.example.org") == "测试")
precondition(LinkGroup.canShare(URL(string:"https://example.org/docs?pageId=4")!))
for value in ["file:///tmp/a","https://user:pwd@example.org","https://example.org/?%74oken=sample","https://example.org/?sig=sample","https://example.org/#auth=sample"] {
 precondition(!LinkGroup.canShare(URL(string:value)!))
}
for dark in [true,false] {
 precondition(PanelFinish.solid.density(dark:dark)==1)
 precondition(PanelFinish.mist.density(dark:dark)>PanelFinish.clear.density(dark:dark))
}
`)
  execFileSync('swift',[file],{cwd:tmp})
})
