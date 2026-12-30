import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const home=fs.mkdtempSync(path.join(os.tmpdir(),'meter-resume-'))
test.after(()=>fs.rmSync(home,{recursive:true,force:true}))
Object.assign(process.env,{HOME:home,MEMPOOL_HOME:home,MEMPOOL_DISCOVERY_HOME:home,CODEX_HOME:home,
  CLAUDE_HOME:home,ANTIGRAVITY_HOME:home,DSH_HOME:home})
const {usage}=await import('../dist/usage.js')
const now=new Date(2026,10,15,13).getTime(),timestamp=new Date(now-1000).toISOString()
const row=(type,payload)=>JSON.stringify({timestamp,type,payload})
const count=n=>row('event_msg',{type:'token_count',info:{total_token_usage:{input_tokens:n,output_tokens:n}}})
const dir=path.join(home,'sessions','2024','01','02'),file=path.join(dir,'old.jsonl')
fs.mkdirSync(dir,{recursive:true})

test('resuming an old thread counts only today’s delta, even after partial writes',async()=>{
  const old=count(70).replace(timestamp,new Date(now-86400000).toISOString())
  const partial=count(84)
  fs.writeFileSync(file,[old,count(75),partial.slice(0,-4)].join('\r\n'))
  fs.utimesSync(file,now/1000,now/1000)
  const output=async at=>(await usage(undefined,at)).today_usage.codex.output
  assert.equal(await output(now),5)
  fs.appendFileSync(file,partial.slice(-4)+'\n')
  fs.utimesSync(file,now/1000,now/1000)
  assert.equal(await output(now+1),14)
  fs.appendFileSync(file,count(90)+'\n')
  fs.utimesSync(file,now/1000,now/1000)
  assert.equal(await output(now+2),20)
  assert.equal(await output(now+3),20)
  assert.equal(await output(now+86400000),0)
})

test('meter reads across chunks, skips quoted transcript totals and keeps progress, quota and activity',async()=>{
  const huge='你🙂'.repeat(210000)
  const item={type:'McpToolCall',status:'completed',server:'pacer_progress',tool:'report_progress',arguments:{percent:67}}
  const data=[
    row('event_msg',{type:'task_started',turn_id:'t'}),
    row('compacted',{message:huge,replacement_history:[JSON.parse(count(98765))]}),
    row('response_item',{type:'reasoning',summary:[huge]}),
    row('response_item',{type:'message',content:huge+count(23456)}),
    row('event_msg',{type:'item_completed',turn_id:'t',pad:huge,item}),
    JSON.stringify({payload:{type:'token_count',rate_limits:{primary:{used_percent:21,window_minutes:300,resets_at:now/1000+10}},
      info:{total_token_usage:{input_tokens:31,output_tokens:23}}},type:'event_msg',timestamp}),
    row('token_usage_record',{turn_id:'t',turn_token_usage:{output_tokens:19}})
  ]
  const sample=async()=>usage([{client:'codex',file,mtime:now}],now)
  fs.writeFileSync(file,count(20)+'\r')
  assert.equal((await sample()).today_usage.codex.output,20)
  fs.writeFileSync(file,data.join('\r'))
  const report=await sample()
  assert.equal(report.today_usage.codex.output,23)
  assert.equal(report.compact.running.percent,67)
  assert.equal(report.compact.running.output,19)
  assert.equal(report.codex_quota.windows[0].remaining,79)
  assert.ok(!fs.readFileSync(path.join(home,'usage-cache.json'),'utf8').includes('你🙂'))
  fs.writeFileSync(file,row('compacted',{message:huge})+'\n')
  const passive=(await sample()).today_usage.codex
  assert.equal(passive.sessions,1)
  assert.equal(passive.total_tokens,0)
})


test('a same-size rewrite with preserved mtime invalidates the counter',async t=>{
  const f=path.join(dir,'rewrite.jsonl')
  const update=async n=>{
    fs.writeFileSync(f,count(n)+'\n')
    fs.utimesSync(f,now/1000,now/1000)
    return (await usage([{client:'codex',file:f,mtime:now}],now)).today_usage.codex.output
  }
  assert.equal(await update(41),41)
  const changed=fs.statSync(f).ctimeMs
  const value=await update(52)
  if(changed===fs.statSync(f).ctimeMs) return t.skip('filesystem has no observable ctime change')
  assert.equal(value,52)
})

test('session events refresh new and resumed transcripts without trusting event paths',async()=>{
  const at=now+180_000
  const add=(name,n,mtime=at)=>{
    const f=path.join(dir,name)
    fs.writeFileSync(f,count(n)+'\n')
    fs.utimesSync(f,mtime/1000,mtime/1000)
    return f
  }
  const sleeping=add('sleeping.jsonl',0,at-86400000)
  const baseline=(await usage(undefined,at)).today_usage.codex.output
  const out=changes=>usage(undefined,at+1000,[],changes).then(x=>x.today_usage.codex.output)
  const extra=add('created.jsonl',3)
  assert.equal(await out(),baseline)
  const events=new Set([extra])
  assert.equal(await out(events),baseline+3)
  assert.equal(events.size,0)
  add('sleeping.jsonl',7)
  assert.equal(await out(new Set([sleeping])),baseline+10)
  const other=path.join(home,'outside.jsonl')
  fs.writeFileSync(other,count(999)+'\n')
  fs.utimesSync(other,at/1000,at/1000)
  assert.equal(await out(new Set([other])),baseline+10)
  fs.unlinkSync(extra)
  assert.equal(await out(new Set([extra])),baseline+7)
})

test('the interactive watcher coalesces paths and leaves a failed watch to normal polling',async t=>{
  if(process.platform!=='darwin'&&process.platform!=='win32')return
  const {watchMeter}=await import('../dist/usage.js')
  const dir=path.join(home,'sessions')
  let report,events=0
  const ctrl=new AbortController()
  const watched=t.mock.method(fs,'watch',(root,options,callback)=>{
    assert.equal(options.persistent,false)
    assert.equal(options.signal,ctrl.signal)
    if(root!==dir)throw Error('not supported')
    report=callback
    return {on(){}}
  })
  const hints=watchMeter(ctrl.signal,()=>events++)
  report('change','ignored.log')
  assert.equal(events,0)
  for(let i=0;i<150;i++)report('change','test'+i+'.jsonl')
  assert.ok(hints.size<=65&&hints.has(''))
  ctrl.abort()
  watched.mock.restore()
})

test('yesterday is an append checkpoint, never a source of today’s counts or cached conversations',async t=>{
  const midnight=new Date(2026,10,20).getTime(),after=midnight+2000
  const dated=(line,at)=>line.replace(timestamp,new Date(at).toISOString())
  const log=name=>path.join(dir,'day-'+name+'.jsonl')
  const logs=['active','rewritten','future','partial','later'].map(log)
  const base=dated(count(80),midnight-2000)
  const next=dated(count(96),after-500)
  const prefix=dated(row('event_msg',{type:'task_started',turn_id:'running'}),midnight-3000)
  const sample=(which,time)=>usage(which.map(file=>({client:'codex',file,mtime:time})),time)
  logs.forEach(f=>fs.writeFileSync(f,base+'\n'))
  fs.writeFileSync(log('active'),prefix+'\n'+base+'\n')
  fs.appendFileSync(log('future'),dated(count(92),midnight+200)+'\n')
  fs.appendFileSync(log('partial'),next.slice(0,21))
  for(const f of logs)fs.utimesSync(f,midnight/1000-1,midnight/1000-1)
  await sample(logs,midnight-1)
  const original=fs.statSync(log('active')).size
  const reads=new Map()
  const open=fs.promises.open
  t.mock.method(fs.promises,'open',async (...args)=>{
    const h=await open(...args)
    const stream=h.createReadStream.bind(h)
    h.createReadStream=opts=>{reads.set(args[0],opts.start);return stream(opts)}
    return h
  })
  assert.equal((await sample([],after)).today_usage.codex.output,0)
  fs.appendFileSync(log('active'),next+'\n')
  fs.writeFileSync(log('rewritten'),dated(count(10),midnight-1200)+'\n'+next+'\n')
  fs.appendFileSync(log('future'),next+'\n')
  fs.appendFileSync(log('partial'),next.slice(21)+'\n')
  const first=await sample(logs.slice(0,4),after)
  assert.equal(first.today_usage.codex.output,16+86+16+16)
  assert.equal(first.today_usage.codex.sessions,4)
  assert.equal(first.compact.running.start,midnight-3000)
  assert.equal(reads.get(log('active')),original)
  for(const name of ['rewritten','partial','future'])assert.equal(reads.get(log(name)),0)
  const saved=JSON.parse(fs.readFileSync(path.join(home,'usage-cache.json'),'utf8'))
  assert.equal(saved.continuations,undefined)
  assert.equal(Object.keys(saved.files).length,4)
  fs.appendFileSync(log('later'),next+'\n')
  assert.equal((await sample(logs,after+1)).today_usage.codex.output,16+86+16+16+16)
  assert.equal(reads.get(log('later')),Buffer.byteLength(base+'\n'))
})

test('parallel Antigravity sessions retain only validated conversation IDs on the meter',async()=>{
  const ids=['37754a00-a49e-4269-be09-af629207c418','cf172af4-c2d7-4aeb-b472-61a585e63e34']
  const rows=[...ids,'private-folder-'+ids[0]].map(id=>{
    const file=path.join(home,'brain',id,'.system_generated','logs','transcript.jsonl')
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.writeFileSync(file,JSON.stringify({created_at:timestamp,type:'USER_INPUT',source:'USER_EXPLICIT',step_index:1})+'\n')
    fs.utimesSync(file,now/1000,now/1000)
    return {file,mtime:now,client:'antigravity'}
  })
  const {compact}=await usage(rows,now)
  assert.equal(compact.tasks.length,3)
  assert.deepEqual(compact.tasks.map(t=>t.thread).filter(Boolean).sort(),ids)
  assert.ok(!JSON.stringify(compact).includes(home))
})
