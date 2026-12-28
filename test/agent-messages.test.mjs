import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createInterface} from 'node:readline'

test('local MCP conversations route by host metadata and require a receipt',async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'mail-'))
  fs.writeFileSync(path.join(home,'workbench.enabled'),'on')
  const children=[]
  t.after(()=>{for(const c of children)c.kill();fs.rmSync(home,{recursive:true,force:true})})
  function host(extra={}) {
    const child=spawn(process.execPath,['dist/cli.js','mcp'],{env:{HOME:home,MEMPOOL_HOME:home,PATH:process.env.PATH,...extra}})
    children.push(child)
    const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
    let id=0
    return async(name,args={},_meta={})=>{
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method:'tools/call',params:{name,arguments:args,_meta}})+'\n')
      const {result}=JSON.parse((await lines.next()).value)
      if(result.isError) throw Error(result.content[0].text)
      return JSON.parse(result.content[0].text)
    }
  }
  const a=host({CODEX_THREAD_ID:'fake-thread'}),b=host({CLAUDE_CODE_SESSION_ID:'fake-claude'}),relay=host()
  const c=(n,args)=>relay(n,args,{'antigravity.google/conversation_id':'fake-agy'})
  await assert.rejects(relay('agent_sessions'),/宿主/)
  await assert.rejects(host({CODEX_THREAD_ID:'one',CLAUDE_CODE_SESSION_ID:'two'})('agent_sessions'),/宿主/)
  assert.equal((await a('agent_team',{action:'choose'})).route.verify,'agy')
  assert.equal((await b('agent_team',{action:'status'})).route,null)
  assert.equal((await a('agent_team',{action:'reset'})).reset,true)
  const {self}=await a('agent_sessions',{label:'设计'})
  const {self:to}=await b('agent_sessions',{label:'开发'})
  assert.equal((await c('agent_sessions',{label:'审查'})).sessions.length,3)
  const args={to,text:'方案 Bearer hidden-example',request_id:'1'}
  await assert.rejects(a('agent_send',{...args,from:to}),/无效/)
  await assert.rejects(a('agent_send',{...args,to:self}),/其他/)
  const {id,status}=await a('agent_send',args)
  assert.equal(status,'queued')
  assert.equal((await a('agent_send',args)).id,id)
  await assert.rejects(a('agent_send',{...args,text:'不同'}),/编号/)
  assert.equal((await c('agent_inbox')).unread,0)
  await assert.rejects(c('agent_send',{reply_to:id,request_id:'2',text:'假回复'}),/只能回复/)
  const inbox=await b('agent_inbox')
  assert.equal(inbox.unread,1)
  assert.equal(inbox.messages[0].text,'方案 Bearer [REDACTED]')
  assert.equal((await b('agent_inbox',{ack:id})).unread,0)
  assert.equal((await a('agent_sent',{id}))[0].status,'received')
  await b('agent_send',{reply_to:id,text:'收到',request_id:'2'})
  const resumed=host({CODEX_THREAD_ID:'fake-thread'})
  assert.equal((await resumed('agent_sent',{id}))[0].status,'replied')
  assert.equal((await resumed('agent_inbox')).messages[0].text,'收到')
  const native='72e7c0c3-a269-47d1-8e9f-1c545f82322a'
  await relay('agent_sessions',{label:'new'},{threadId:native})
  assert.ok(!JSON.stringify(await c('agent_sessions')).includes(native))
  assert.ok(JSON.parse(fs.readFileSync(path.join(home,'agent-messages.json'))).sessions.find(s=>s.label==='new').resume===native)
  await b('agent_sessions',{leave:true})
  await assert.rejects(a('agent_send',{...args,request_id:'3'}),/其他/)
  assert.doesNotMatch(fs.readFileSync(path.join(home,'agent-messages.json'),'utf8'),/hidden-example|fake-thread/)
  await assert.rejects(host({MEMPOOL_COLLAB:'0'})('agent_sessions'),/未知工具/)
})
