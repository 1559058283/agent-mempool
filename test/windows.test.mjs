import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {windowsAgyPaths} from '../dist/antigravity-quota.js'
test('Windows CLI discovery rejects relative PATH entries and shell shims',()=>{
 const files=windowsAgyPaths('C:\\Users\\demo',{PATH:'.;C:\\Tools;relative;D:\\bin'})
 assert(files.includes('C:\\Tools\\agy.exe'))
 assert(files.every(f=>path.win32.isAbsolute(f)&&f.endsWith('agy.exe')))
})
test('bridge returns no private data for empty store or malformed invitation',t=>{
 const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'win-demo-')))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const env={...process.env,HOME:tmp,USERPROFILE:tmp,MEMPOOL_HOME:tmp,MEMPOOL_DISCOVERY_HOME:tmp}
 const input='{"op":"list"}\n{"op":"connect","text":"private-demo"}\n{"op":"meter"}\n'
 const result=execFileSync(process.execPath,['windows/bridge.mjs'],{input,env,encoding:'utf8',timeout:15000})
 assert(!result.includes('private-demo'))
 const rows=result.trim().split('\n').map(s=>JSON.parse(s))
 assert.deepEqual(rows.find(r=>r.kind==='list').data,[])
 assert.equal(rows.find(r=>r.kind==='error').data,'connect')
 assert.equal(rows.find(r=>r.kind==='meter').data.tokens,0)
})
test('Windows reports automatic receipt without exposing file paths or asking for approval',t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'win-offer-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 fs.mkdirSync(path.join(tmp,'windows'))
 fs.mkdirSync(path.join(tmp,'dist'))
 fs.copyFileSync('windows/bridge.mjs',path.join(tmp,'windows/bridge.mjs'))
 fs.writeFileSync(path.join(tmp,'package.json'),'{"type":"module"}')
 for(const [file,body] of Object.entries({
  'antigravity-quota':'export const antigravityQuota=null',
  usage:'export const usage=null',store:'export const redact=s=>s',
  colleagues:`export const peerTools=()=>({}),sendFile=null,colleague=()=>JSON.stringify([{id:'demo',label:'sample'}])`,
  cli:`console.log('RECEIVED private-fixture.txt');console.log('RECEIVED '+JSON.stringify('/hidden/Received-Lin-123/sample.txt'))`
 }))fs.writeFileSync(path.join(tmp,'dist',file+'.js'),body)
 const result=execFileSync(process.execPath,['windows/bridge.mjs'],{cwd:tmp,input:'{"op":"list"}\n',encoding:'utf8',timeout:5000})
 const events=result.trim().split('\n').map(s=>JSON.parse(s))
 assert.deepEqual(events.filter(e=>e.kind==='received'),[{kind:'received',data:true},{kind:'received',data:{sender:'sample',folder:'Received-Lin-123',file:'sample.txt'}}])
 assert.doesNotMatch(result,/hidden|private-fixture|offer|cancelled/)
})
test('Windows categories use only HTTP(S) without embedded credentials',async()=>{
 const {linkRows}=await import('../windows/library.mjs')
 const rows=linkRows(['https://grafana.example.org','https://docs.example.org','file:///tmp/x','https://u:p@example.org','bad'].map(url=>({url,title:'demo'})))
 assert.deepEqual(rows.map(r=>r.group),['日志与监控','需求与文档'])
 assert.equal(rows[0].key.length,64)
})
test('Windows workbench is opt-in, keeps command arguments private and clears view when switched off',t=>{
 const tmp=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'desk-test-')))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const env={...process.env,HOME:tmp,USERPROFILE:tmp,MEMPOOL_HOME:tmp,MEMPOOL_DISCOVERY_HOME:tmp,CODEX_HOME:path.join(tmp,'.codex')}
 const dir=path.join(env.CODEX_HOME,'sessions')
 fs.mkdirSync(dir,{recursive:true})
 const timestamp=new Date().toISOString()
 const payload=[{type:'message',role:'user',content:[{type:'input_text',text:'Describe the build'}]},{type:'function_call',name:'exec_command',call_id:'t',arguments:JSON.stringify({cmd:'npm test --private-canary'})}]
 fs.writeFileSync(path.join(dir,'desk.jsonl'),JSON.stringify({type:'session_meta',timestamp,payload:{cwd:tmp}})+'\n'+payload.map(payload=>JSON.stringify({type:'response_item',timestamp,payload})).join('\n')+'\n')
 const call=msg=>JSON.parse(execFileSync(process.execPath,['windows/bridge.mjs'],{input:JSON.stringify(msg)+'\n',env,encoding:'utf8',timeout:15000})).data
 assert.equal(call({op:'desk'}).enabled,false)
 const active=call({op:'desk',text:'on'})
 assert.equal(active.enabled,true)
 const file=path.join(dir,'desk.jsonl')
 assert.equal(active.sessions.length,1,JSON.stringify({native:fs.realpathSync.native(file),file,truncated:active.truncated,agents:active.agents.length}))
 assert.equal(active.sessions[0].client,'codex')
 assert.doesNotMatch(JSON.stringify(active),/private-canary|watchFiles/)
 const key=active.sessions[0].sessionKey
 assert.match(key,/^[a-f0-9]{16}$/)
 fs.copyFileSync(file,path.join(dir,'second.jsonl'))
 fs.appendFileSync(file,JSON.stringify({type:'response_item',timestamp:new Date().toISOString(),payload:payload[0]})+'\n')
 const rescanned=call({op:'desk',text:'scan'}).sessions
 assert.equal(new Set(rescanned.map(s=>s.sessionKey)).size,2)
 assert.ok(rescanned.find(s=>s.sessionKey===key)?.items.length>active.sessions[0].items.length)
 assert.deepEqual(call({op:'desk',text:'off'}).sessions,[])
 assert.equal(call({op:'save',text:'My note'}),true)
 const [note]=call({op:'notes'})
 assert.equal(call({op:'detail',id:note.id}).body,'My note')
 assert.equal(call({op:'save',text:'My note'}),'save')
})
test('Windows tasks work offline and reject a stale click before restoring',t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'win-tasks-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const env={...process.env,HOME:tmp,USERPROFILE:tmp,MEMPOOL_HOME:tmp}
 const run=(action,row={})=>JSON.parse(execFileSync(process.execPath,['windows/bridge.mjs'],{
  input:JSON.stringify({op:'tasks',text:JSON.stringify({action,id:row.id,revision:row.revision,title:'我的任务'})})+'\n',
  env,encoding:'utf8',timeout:15000}))
 assert.deepEqual(run('list').data.items,[])
 const [added]=run('add').data.items
 assert.equal(added.title,'我的任务')
 const [removed]=run('trash',added).data.items
 assert.ok(removed.trashed)
 assert.equal(run('done',added).kind,'error')
 const [restored]=run('restore',removed).data.items
 assert.equal(restored.state,added.state)
 assert.equal(restored.id,added.id)
 assert.ok(!restored.trashed)
})
test('Windows review uses the selected draft and refuses unknown review and sharing actions', t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'win-review-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const env={...process.env,HOME:tmp,USERPROFILE:tmp,MEMPOOL_HOME:tmp,MEMPOOL_DISCOVERY_HOME:tmp}
 const call=msg=>JSON.parse(execFileSync(process.execPath,['windows/bridge.mjs'],{
  input:JSON.stringify(msg)+'\n',env,encoding:'utf8',timeout:15000
 }).trim())
 const file=path.join(tmp,'dream-inbox.json')
 fs.writeFileSync(file,JSON.stringify(['one','two'].map(id=>({
  id,status:'pending',repo:'/private/demo',action:'ADD_RULE',body:'example',source_stamps:{},evidence:[],title:id
 }))))
 assert.equal(call({op:'reviewCount'}).data,2)
 assert.equal(call({op:'reviews'}).data[0].repo,'demo')
 assert.equal(call({op:'decide',id:'one',text:'delete'}).kind,'error')
 assert.equal(call({op:'decide',id:'missing',text:'approve'}).kind,'error')
 assert.deepEqual(call({op:'decide',id:'two',text:'reject'}).data.map(r=>r.id),['one'])
 assert.deepEqual(JSON.parse(fs.readFileSync(file)).map(r=>r.status),['pending','rejected'])
 for(const args of [{action:'remove'},{action:'scope-layers',keys:['other']}]){
  assert.equal(call({op:'sharing',id:'invalid',text:JSON.stringify(args)}).kind,'error')
 }
})
test('Windows node editor reads, saves and rejects stale revisions over the bridge',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nodes-win-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 const run=body=>JSON.parse(execFileSync(process.execPath,['windows/bridge.mjs'],{
   env:{...process.env,MEMPOOL_HOME:root,HOME:root,USERPROFILE:root,CODEX_HOME:root,CLAUDE_CONFIG_DIR:root},
   input:JSON.stringify({op:body?'saveNodes':'nodes',id:'default',text:JSON.stringify(body)})+'\n',encoding:'utf8'}))
 const {data}=run()
 assert.equal(data.review,'claude')
 assert.equal(run({...data,fixes:1}).kind,'saveNodes')
 assert.equal(run().data.fixes,1)
 assert.equal(run(data).kind,'error')
})

test('rapid Windows selection returns the latest task or note even when an earlier read fails',t=>{
 const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'win-selection-')))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const env={...process.env,HOME:tmp,USERPROFILE:tmp,MEMPOOL_HOME:tmp,MEMPOOL_DISCOVERY_HOME:tmp,CODEX_HOME:path.join(tmp,'.codex')}
 const send=(...rows)=>execFileSync(process.execPath,['windows/bridge.mjs'],{
  input:rows.map(row=>JSON.stringify(row)).join('\n')+'\n',env,encoding:'utf8',timeout:15000
 }).trim().split('\n').map(line=>JSON.parse(line))
 const sid='b'.repeat(32),id=sid+'-'+crypto.randomUUID()
 fs.mkdirSync(path.join(tmp,'team-routes'))
 fs.writeFileSync(path.join(tmp,'team-routes',sid+'.json'),JSON.stringify({job:{id,title:'回执测试',created:Date.now(),log:[],stage:'done',route:{}}}))
 send({op:'desk',text:'on'})
 send({op:'save',text:'selected note'})
 const notesDir=path.join(tmp,'projects','shop','changes')
 fs.mkdirSync(notesDir,{recursive:true})
 fs.writeFileSync(path.join(notesDir,'test.md'),'---\ntitle: A project note\nstatus: active\n---\nA receipt')
 const [note,project]=send({op:'notes'})[0].data
 assert.equal(project.repo,'shop')
 for(const [op,key,field] of [['tasktrace',id,'taskID'],['detail',note.id,'id'],['detail',project.id,'id']]){
  const replies=send({op,id:'missing',request:1},{op,id:key,request:2},{op,id:key,request:3})
  assert.equal(replies.at(-1).request,3)
  assert.equal(replies.at(-1).data[field],key)
  const stale=send({op,id:key,request:4},{op,id:'missing',request:5})
  assert.deepEqual(stale.at(-1),{kind:'error',data:op,request:5})
 }
})
