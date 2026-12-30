import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'

function sandbox(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'timeline-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const env={PATH:process.env.PATH,HOME:root,MEMPOOL_HOME:root}
  const save=(file,rows)=>{
    const name=path.join(root,file)
    fs.mkdirSync(path.dirname(name),{recursive:true})
    fs.writeFileSync(name,rows.map(r=>JSON.stringify(r)).join('\n')+'\n')
    return name
  }
  const read=(...args)=>JSON.parse(execFileSync(process.execPath,['dist/cli.js','timeline',...args],{env,encoding:'utf8'}))
  return {read,save,root}
}
const now=Date.now()
const stamp=n=>new Date(now+n).toISOString()
const codex=(n,payload,type='response_item')=>({type,timestamp:stamp(n),payload})
const meta=codex(-500,{cwd:'/workspace/orders'},'session_meta')
const chat=n=>codex(n,{role:'user',type:'message',content:[{type:'input_text',text:'问订单 '+n}]})
const native=(n,item)=>codex(n,{type:'item_completed',item,started_at_ms:now+n-320,completed_at_ms:now+n},'event_msg')

test('Codex native receipts replace wrapper calls, keep failures and file scope without patch contents',t=>{
  const {save,read}=sandbox(t)
  const file=save('.codex/sessions/a.jsonl',[
    meta,chat(-450),codex(-90,{type:'user_message',message:'DUPLICATE'},'event_msg'),
    codex(-80,{type:'message',role:'developer',content:'HIDDEN'}),
    codex(-77,{type:'message',role:'assistant',content:'::browser-complete{title="HIDDEN"}'}),
    codex(-75,{type:'reasoning',summary:'HIDDEN'}),
    codex(-70,{type:'custom_tool_call',name:'exec',input:'await tools.exec_command()',call_id:'wrap'}),
    native(-65,{id:'x',type:'CommandExecution',command:['sh','-c','npm test --token HIDDEN'],status:'completed',exit_code:1,aggregated_output:'HIDDEN'}),
    native(-60,{id:'p',type:'FileChange',status:'completed',changes:{'/Users/HIDDEN/app/src/order.ts':{type:'update',unified_diff:'@@\n-HIDDEN\n+HIDDEN\n+HIDDEN'}}}),
    native(-50,{id:'m',type:'McpToolCall',tool:'report_progress',status:'completed'}),
    codex(-49,{type:'custom_tool_call_output',call_id:'wrap',output:'HIDDEN'}),
    codex(-40,{type:'message',role:'assistant',content:'完成 Bearer HIDDEN'}),
    native(-20,{id:'s',type:'CommandExecution',command:['sh','-c',"Path('dir/order.ts').write_text('HIDDEN')"],exit_code:0})
  ])
  const {items}=read(file)
  assert.deepEqual(items.map(x=>x.kind),['chat','file','file','tool','chat'])
  assert.equal(items[1].status,'unknown')
  assert.match(items[2].detail,/order\.ts.*\+2 −1/)
  assert.equal(items[3].status,'error')
  assert.equal(items[3].duration,320)
  assert.doesNotMatch(JSON.stringify(items),/DUPLICATE|HIDDEN/)
})
test('Claude, Codex and Antigravity stay separated by transcript, never expose arguments or raw results',t=>{
  const {save,read}=sandbox(t)
  const claude=save('.claude/projects/a/one.jsonl',[
    {type:'user',timestamp:stamp(-70),message:{content:'<environment_context>HIDDEN</environment_context>查下订单'}},
    {type:'assistant',timestamp:stamp(-30),message:{content:[{type:'thinking',thinking:'HIDDEN'},{type:'tool_use',name:'Edit',id:'same',input:{file_path:'/tmp/.env',new_string:'HIDDEN'}}]}},
    {type:'user',timestamp:stamp(-10),message:{content:[{type:'tool_result',tool_use_id:'same',content:'HIDDEN',is_error:true}]}}
  ])
  save('.codex/sessions/a.jsonl',[meta,
    codex(-40,{type:'function_call',name:'exec_command',call_id:'same',arguments:'{"cmd":"git diff"}'}),
    codex(-20,{type:'function_call_output',call_id:'same',output:'Process exited with code 0\nHIDDEN'})])
  save('.gemini/antigravity/brain/agy/.system_generated/logs/transcript.jsonl',[
    {type:'PLANNER_RESPONSE',source:'MODEL',created_at:stamp(-1),content:'检查完成',thinking:'HIDDEN',tool_calls:[{name:'write_file',args:{Path:'src/test.ts',Content:'HIDDEN'}}]}])
  const {items}=read()
  assert.equal(items.length,5)
  assert.equal(items.find(i=>i.client==='codex').status,'ok')
  assert.equal(items.find(i=>i.client==='antigravity'&&i.kind==='file').status,'unknown')
  const other=read(claude).items
  assert.equal(other[0].status,'error')
  assert.equal(other[0].duration,20)
  assert.equal(other[1].detail,'查下订单')
  assert.ok(other.every(i=>i.client==='claude'))
  assert.doesNotMatch(JSON.stringify(items),/HIDDEN|\.env/)
})
test('scoped pagination covers older messages exactly once and refuses ignored files, links and unrelated JSONL',t=>{
  const {save,read,root}=sandbox(t)
  const file=save('.codex/sessions/a.jsonl',[meta,...Array.from({length:522},(_,i)=>chat(i-550))])
  const foreign=save('other.jsonl',[meta,chat(0)])
  fs.symlinkSync(foreign,path.join(root,'.codex/sessions/link.jsonl'))
  const page=read(file)
  assert.equal(page.watchFiles,undefined)
  assert.deepEqual(read(file,'0','--watch').watchFiles,[file])
  assert.ok(page.next)
  const older=read(file,String(page.next))
  assert.equal(new Set([...page.items,...older.items].map(x=>x.id)).size,522)
  assert.equal(older.next,undefined)
  assert.ok(read(foreign).unsupported)
  fs.writeFileSync(path.join(root,'ignored-sessions.json'),JSON.stringify([fs.realpathSync(file)]))
  assert.deepEqual(read().items,[])
  assert.ok(read(file).unsupported)
})
test('opening one transcript skips unrelated trees without widening the session boundary',t=>{
  const {root,save,read}=sandbox(t)
  const file=save('.codex/sessions/2026/10/01/demo.jsonl',[meta,chat(-1)])
  save('.codex/sessions/2026/10/010/another.jsonl',[meta,chat(-1)])
  save('.codex/sessions/2026/11/01/separate.jsonl',[meta,chat(-2)])
  save('.claude/projects/another/f.jsonl',[])
  const omitted=['subagents','.hidden'].map(d=>save('.codex/sessions/'+d+'/demo.jsonl',[meta,chat(-3)]))
  for(const hidden of omitted)assert.equal(read(hidden).unsupported,true)
  const link=path.join(root,'.codex/sessions/link.jsonl')
  fs.symlinkSync(file,link)
  assert.equal(read(link).unsupported,true)
  const probe=`
    import fs from 'node:fs'
    import {timeline} from './dist/timeline.js'
    const readdir=fs.readdirSync,visited=[]
    fs.readdirSync=(dir,...args)=>{visited.push(dir);return readdir(dir,...args)}
    const page=timeline(process.argv[1],0,Date.now(),true)
    console.log(JSON.stringify({visited,files:page.watchFiles,n:page.items.length}))
  `
  const result=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',probe,file],{
    env:{PATH:process.env.PATH,HOME:root,MEMPOOL_HOME:root},encoding:'utf8'
  }))
  assert.deepEqual(result.files,[file])
  assert.equal(result.n,1)
  assert.ok(result.visited.includes(path.dirname(file)))
  for(const other of ['.codex/sessions/2026/10/010','.codex/sessions/2026/11','.claude/projects']){
    assert.ok(!result.visited.includes(path.join(root,other)))
  }
})
test('a large log tail skips partial lines and keeps earlier pages available',t=>{
  const {save,read}=sandbox(t)
  const file=save('.codex/sessions/long.jsonl',[meta,chat(-3),codex(-2,{type:'reasoning',content:'X'.repeat(2200000)}),chat(-1)])
  fs.appendFileSync(file,'{"partial":')
  const recent=read(file)
  assert.deepEqual(recent.items.map(x=>x.detail),['问订单 -1'])
  assert.ok(recent.next)
  const prev=read(file,String(recent.next))
  assert.deepEqual(prev.items.map(x=>x.detail),['问订单 -3'])
})

test('CLI tools correlate by call ID, suppress duplicate outputs, preserve the thread name and bound chat previews',t=>{
  const {read,save}=sandbox(t)
  save('.codex/session_index.jsonl',[{id:'receipt',thread_name:'核对订单回执'}])
  const file=save('.codex/sessions/receipt.jsonl',[
    codex(-50,{id:'receipt'},'session_meta'),
    codex(-42,{type:'custom_tool_call',name:'apply_patch',call_id:'edit',input:'*** Update File: src/pay.ts\n-HIDDEN\n+HIDDEN'}),
    codex(-39,{type:'function_call',name:'exec_command',call_id:'test',arguments:JSON.stringify({cmd:'export REGION=HIDDEN; cd /app && npm test --password HIDDEN'})}),
    codex(-30,{type:'function_call_output',call_id:'test',output:'Exit code: 1\nHIDDEN'}),
    codex(-20,{type:'patch_apply_end',call_id:'edit',success:false,changes:{'src/pay.ts':{type:'update'}}},'event_msg'),
    codex(-10,{type:'custom_tool_call_output',call_id:'edit',output:'Success. Updated the following files'}),
    codex(-1,{type:'message',role:'assistant',content:'测试已结束。'.repeat(120)})
  ])
  const {items}=read(file)
  assert.deepEqual(items.map(i=>i.session),Array(3).fill('核对订单回执'))
  assert.equal(items[1].title,'运行测试')
  assert.equal(items[1].status,'error')
  assert.equal(items[2].status,'error')
  assert.ok(items[0].detail.length<=360)
  assert.doesNotMatch(JSON.stringify(items),/HIDDEN/)
})


test('agy CLI receipts and the CLI transcript identify the same thread without spilling the command or system metadata',t=>{
  const {read,save}=sandbox(t)
  const id='12345678-1234-4321-8888-123456abcdef'
  const cli=save('.gemini/antigravity-cli/brain/'+id+'/.system_generated/logs/transcript.jsonl',[
    {source:'USER_EXPLICIT',type:'USER_INPUT',created_at:stamp(-70),content:'<USER_REQUEST>回执测试</USER_REQUEST>\n<ADDITIONAL_METADATA>HIDDEN'},
    {source:'SYSTEM_SDK',type:'SYSTEM_MESSAGE',created_at:stamp(-60),content:'HIDDEN'},
    {source:'MODEL',type:'PLANNER_RESPONSE',created_at:stamp(-50),content:'收到'}
  ])
  save('.codex/sessions/current.jsonl',[meta,native(-45,{type:'CommandExecution',command:['zsh','-lc','agy --output-format json -p HIDDEN'],
    exit_code:0,aggregated_output:JSON.stringify({conversation_id:id,response:'HIDDEN'})}),
    native(-30,{type:'CommandExecution',command:['agy --conversation '+id+' -p HIDDEN'],exit_code:1}),
    native(-20,{type:'CommandExecution',command:['agy --help'],exit_code:0})])
  const {items}=read()
  assert.equal(items.filter(x=>x.handoff==='antigravity').length,2)
  assert.equal(items[0].session,'CLI · abcdef')
  assert.equal(items[0].title,'回复')
  assert.equal(items.at(-2).status,'error')
  assert.equal(items.at(-1).detail,'agy CLI · abcdef')
  assert.equal(items.at(-1).time,now-45-320)
  assert.deepEqual(read(cli).items.map(x=>x.detail),['收到','回执测试'])
  assert.doesNotMatch(JSON.stringify(items),/HIDDEN/)
})

test('agy single tool receipts use adjacent step IDs, without guessing parallel results',t=>{
  const {read,save}=sandbox(t)
  const record=(step_index,type,status,tool_calls)=>({step_index,type,source:'MODEL',created_at:stamp(step_index-50),status,tool_calls})
  const tool={name:'read_file',args:{Path:JSON.stringify('/tmp/tmp.sandbox/probe.txt')}}
  save('.gemini/antigravity-cli/brain/t/.system_generated/logs/transcript.jsonl',[
    record(1,'PLANNER_RESPONSE','DONE',[tool]),record(2,'GENERIC','DONE'),
    record(3,'PLANNER_RESPONSE','DONE',[tool]),record(4,'GENERIC','ERROR'),
    record(5,'PLANNER_RESPONSE','DONE',[tool,tool]),record(6,'GENERIC','ERROR'),record(7,'GENERIC','DONE'),
    record(8,'PLANNER_RESPONSE','DONE',[{name:'call_mcp_tool',args:{ToolName:JSON.stringify('report_progress')}}])
  ])
  const {items}=read()
  assert.equal(items[0].detail,'probe.txt')
  assert.deepEqual(items.map(i=>i.status),['unknown','unknown','error','returned'])
})

test('branch history follows full IDs, isolates two turns, and never includes a different CLI session with the same suffix',t=>{
  const {save,read,root}=sandbox(t)
  const id='01111111-2222-3333-4444-123456abcdef'
  const file=x=>'.gemini/antigravity-cli/brain/'+x+'/.system_generated/logs/transcript.jsonl'
  const input=(n,content)=>({type:'USER_INPUT',source:'USER_EXPLICIT',created_at:stamp(n),content})
  const reply=(n,content)=>({type:'PLANNER_RESPONSE',source:'MODEL',created_at:stamp(n),content})
  const child=save(file(id),[
    input(-19000,'HIDDEN'),reply(-18000,'HIDDEN'),
    input(-14500,'查文件'),{...reply(-14000,''),tool_calls:[{name:'read_file',args:{Path:'main.ts'}}]},reply(-12000,'已读取'),
    input(-7500,'检查测试'),reply(-7000,'已通过'),input(-500,'HIDDEN'),reply(-300,'HIDDEN')
  ])
  save(file('02222222'+id.slice(8)),[input(-14500,'HIDDEN'),reply(-14000,'HIDDEN')])
  function run(n,ms,thread=id) {
    return codex(n,{type:'item_completed',started_at_ms:now+n-ms,completed_at_ms:now+n,
      item:{type:'CommandExecution',command:['agy --conversation '+thread+' -p HIDDEN'],exit_code:0}},'event_msg')
  }
  const parent=save('.codex/sessions/root.jsonl',[meta,run(-11000,4000),run(-5000,3000),...Array.from({length:550},(_,i)=>chat(i-2500))])
  assert.equal(read(parent).items.filter(a=>a.handoff).length,0)
  const linked=read(parent,'0','--branches')
  assert.deepEqual(linked.items.map(a=>a.branch.map(s=>s.detail)),[['检查测试','已通过'],['查文件','main.ts','已读取']])
  assert.ok(linked.watchFiles.includes(child))
  assert.doesNotMatch(JSON.stringify(linked.items),/HIDDEN|01111111-2222/)
  const other=save('.codex/sessions/ambiguous.jsonl',[meta,run(-5000,10000)])
  assert.equal(read(other).items[0].branch,undefined)
  fs.writeFileSync(path.join(root,'ignored-sessions.json'),JSON.stringify([fs.realpathSync(child)]))
  const skipped=read(parent,'0','--branches')
  assert.ok(!skipped.watchFiles.includes(child))
  assert.ok(skipped.items.every(a=>!a.branch))
})
test('Claude CLI JSON receipt scopes a branch to the matching transcript, not an arbitrary file or stdout',t=>{
  const {save,read}=sandbox(t)
  const id='aaaaaaaa-2222-3333-4444-123456abcdef'
  save('.claude/projects/example/'+id+'.jsonl',[
    {type:'user',sessionId:id,timestamp:stamp(-4000),message:{content:'帮忙审查'}},
    {type:'assistant',timestamp:stamp(-3700),message:{content:[{type:'tool_use',id:'e',name:'Edit',input:{file_path:'src/a.ts',new_string:'PRIVATE'}}]}},
    {type:'user',timestamp:stamp(-3600),message:{content:[{type:'tool_result',tool_use_id:'e',content:'PRIVATE'}]}},
    {type:'assistant',timestamp:stamp(-3000),message:{content:'已修改'}}
  ])
  const f=save('.codex/sessions/current.jsonl',[meta,codex(-1000,{type:'item_completed',started_at_ms:now-5000,completed_at_ms:now-1000,
    item:{type:'CommandExecution',command:['claude -p PRIVATE --output-format json'],exit_code:0,aggregated_output:JSON.stringify({session_id:id,result:'PRIVATE'})}},'event_msg')])
  const page=read(f)
  assert.deepEqual(page.items[0].branch.map(a=>a.detail),['帮忙审查','src/a.ts','已修改'])
  assert.equal(page.items[0].branch[1].status,'ok')
  assert.doesNotMatch(JSON.stringify(page),/PRIVATE|aaaaaaa-/)
})

test('workbench shows only proven concurrent calls in the same session, no commands or args',t=>{
  const {root,save}=sandbox(t)
  const env={PATH:process.env.PATH,HOME:root,USERPROFILE:root,MEMPOOL_HOME:root}
  const run=(action)=>JSON.parse(execFileSync(process.execPath,['dist/cli.js','desk',action],{env,encoding:'utf8'}))
  const command=(end,bin)=>native(end,{type:'CommandExecution',command:[bin+' -p PRIVATE'],exit_code:0})
  save('.codex/sessions/a.jsonl',[meta,command(-1100,'agy'),command(-1000,'claude')])
  save('.codex/sessions/b.jsonl',[meta,command(-1000,'agy')])
  assert.equal(run('scan').enabled,false)
  run('on')
  const out=run('scan')
  const groups=out.sessions.flatMap(row=>row.items.flatMap(item=>item.parallel?[item.parallel]:[]))
  assert.equal(groups.length,1)
  assert.equal(groups[0].peak,2)
  assert.equal(groups[0].overlap,220)
  assert.deepEqual(groups[0].spans.map(s=>s.agent),['antigravity','claude'])
  assert.doesNotMatch(JSON.stringify(groups),/PRIVATE/)
})
