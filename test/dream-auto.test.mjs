import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {workingRepo} from '../dist/store.js'

test('local Dream respects thresholds, skips guesses, isolates credentials and never self-approves', t=>{
  const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'auto-')))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const root=path.join(home,'workspace'),repo=path.join(root,'demo'),pool=path.join(home,'pool')
  execFileSync('git',['init','-q',repo])
  const dir=path.join(pool,'archive','demo',workingRepo(repo).id)
  fs.mkdirSync(dir,{recursive:true})
  const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url))
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,[cli,'dream',...args],{cwd:home,encoding:'utf8',env:{
    PATH:process.env.PATH,HOME:home,MEMPOOL_HOME:pool,MEMPOOL_DREAM_WORKSPACE:root,MEMPOOL_ENABLE_LLM:'0'}}))
  const note=(id,text)=>fs.writeFileSync(path.join(dir,id+'.md'),text)
  note('one','<environment_context>\n禁止记录系统提示里的测试内容\n</environment_context>\n用户：已验证，必须保留原始返回值，不能被重试覆盖。 Cookie: abcXYZ')
  assert.equal(run('auto').processed,0)
  note('two','用户：可能是锁竞争导致的根因，是否属实？')
  note('three','助手：已复现，根因是重复提交导致重复入账，已修复。')
  const first=run('auto')
  assert.equal(first.processed,3)
  assert.equal(first.added,2)
  const list=run('list')
  assert.ok(list.every(d=>d.status==='pending'&&d.evidence[0].archive_ref))
  assert.doesNotMatch(JSON.stringify(list),/abcXYZ|系统提示|锁竞争/)
  assert.equal(run('auto').available,0)
  run('reject',list[0].id)
  note('copy',fs.readFileSync(path.join(dir,'one.md'),'utf8'))
  assert.equal(run('auto','--min-sessions','1').added,0)
  note('copy','根因已验证，必须隔离不同工作树的索引和指针。')
  assert.equal(run('auto','--min-sessions','1').added,1)
  assert.deepEqual(fs.readdirSync(repo),['.git'])
  assert.equal(run('list').length,3)
})

test('HUD timer handles night catch-up, idle cooldown and simultaneous triggers',{skip:process.platform!=='darwin'},t=>{
  const swift=fs.readFileSync(new URL('../macos/MempoolPopover.swift',import.meta.url),'utf8')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dream-clock-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=path.join(dir,'clock.swift')
  fs.writeFileSync(file,'import Foundation\n'+swift.slice(swift.indexOf('private struct DreamTimer'),swift.indexOf('private let dreamPrefs'))+`
let calendar = Calendar.current
let today = calendar.startOfDay(for:Date())
func due(_ hour:Int, _ idle:Double, night:Bool=true, enabled:Bool=true, last:Date?=nil, ran:Date?=nil) -> String? {
    let now = calendar.date(bySettingHour:hour,minute:0,second:0,of:today)!
    return DreamTimer.due(now,night:night,hour:3,idle:enabled,minutes:30,inactive:idle,last:last,lastNight:ran)
}
assert(due(1,1799)==nil)
assert(due(1,1800)=="空闲")
assert(due(3,1800)=="夜间")
assert(due(11,0)=="夜间")
assert(due(11,0,ran:today)==nil)
assert(due(11,3600,night:false,enabled:false)==nil)
assert(due(12,3600,last:calendar.date(bySettingHour:11,minute:45,second:0,of:today),ran:today)==nil)
assert(due(12,3600,last:today,ran:today)=="空闲")
`)
  execFileSync('/usr/bin/swift',[file])
})
