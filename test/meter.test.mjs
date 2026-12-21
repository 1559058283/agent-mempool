import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
const home=process.env.MEMPOOL_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'meter-'))
process.env.HOME=home
test.after(()=>fs.rmSync(home,{recursive:true,force:true}))
const {usage}=await import('../dist/usage.js')
function send(client,percent){
  const input=[{method:'tools/list'},...['memory_search','report_progress'].map(name=>({method:'tools/call',params:{name,arguments:{task_id:'hidden-id',title:'demo Bearer privatevalue',percent,output_tokens:123}}}))]
    .map((x,id)=>JSON.stringify({id,jsonrpc:'2.0',...x})).join('\n')+'\n'
  const [list,other,resp]=execFileSync(process.execPath,['dist/cli.js','mcp','--meter',client],{input,encoding:'utf8'}).trim().split('\n').map(line=>JSON.parse(line).result)
  assert.deepEqual(list.tools.map(x=>x.name),['report_progress'])
  assert.ok(other.isError)
  return resp
}
test('Grok 与 Muse 独立上报、权限隔离、脱敏、完成和超时',async()=>{
  assert.ok(send('muse',110).isError)
  assert.ok(!send('muse',31).isError)
  assert.ok(!send('grok',65).isError)
  const current=(await usage([])).compact
  assert.equal(current.tasks.length,2)
  assert.equal(current.running.percent,65)
  assert.equal(current.running.output,123)
  assert.doesNotMatch(fs.readFileSync(path.join(home,'external-meter.json'),'utf8'),/privatevalue|hidden-id/)
  send('muse',100)
  const done=(await usage([])).compact
  assert.equal(done.tasks.length,1);assert.equal(done.ending.client,'muse')
  const stale=(await usage([],Date.now()+310000)).compact
  assert.equal(stale.tasks.length+stale.ends.length,0)
})

test('空清单在两次刷新间复用，6 秒后重新探测',async()=>{
  const now=new Date().setHours(12,0,0,0)
  const file=path.join(home,'usage-files.json')
  const stamp=()=>JSON.parse(fs.readFileSync(file,'utf8')).at
  await usage([],now)
  await usage(undefined,now+2000)
  assert.equal(stamp(),now)
  await usage(undefined,now+6000)
  assert.equal(stamp(),now+6000)
})
