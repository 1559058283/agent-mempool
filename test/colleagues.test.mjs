import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'

const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url))
const mod=new URL('../dist/colleagues.js',import.meta.url).href
const peer=new URL('../dist/peer.js',import.meta.url).href
test('长期配对、独立授权、反向拒绝、重启、改卡失效、撤回、过期与禁用', {timeout:150000},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'trusted-'))
  const children=[]
  t.after(()=>{for(const p of children)if(p.exitCode===null)p.kill();fs.rmSync(root,{recursive:true,force:true})})
  const env=side=>({HOME:root,MEMPOOL_HOME:path.join(root,side),PATH:process.env.PATH,MEMPOOL_DISCOVERY_HOME:root})
  const dir=path.join(root,'host','projects','sandbox','id','changes')
  fs.mkdirSync(dir,{recursive:true})
  const write=(name,text)=>fs.writeFileSync(path.join(dir,name+'.md'),'---\ntitle: '+name+'\nstatus: active\n---\n'+text)
  write('Orchid','Orchid uses DeltaRouter\nCookie: FakeSensitiveData')
  write('Cedar','Cedar uses OtherRoute')
  const mem=(side,args,input='',extra={})=>execFileSync(process.execPath,[cli,...args],{env:{...env(side),...extra},cwd:root,input,encoding:'utf8',stdio:'pipe'}).trim()
  const cards=JSON.parse(mem('host',['a2a','catalog']))
  const list=side=>JSON.parse(mem(side,['colleague','list']))
  function start(side,script){
    const p=spawn(process.execPath,['--input-type=module','-e',`import {peer} from '${peer}';import {servePeer,sendFile} from '${mod}';try{${script}}catch{console.log('FAILED')}`],{env:env(side),cwd:root})
    children.push(p)
    const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
    return {read:async()=> (await lines.next()).value,send:s=>p.stdin.write(s+'\n'),stop:async()=>{p.stdin.end();if(p.exitCode===null)await once(p,'exit')}}
  }
  const mcp=(side,name,args={},extra={})=>JSON.parse(mem(side,['mcp'],JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:args}})+'\n',extra)).result
  const ask=(side,id,q,engine)=>{
    const input=JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:id===null?{name:'memory_backend_lookup',arguments:{topic:q}}:{name:q===undefined?(engine==='list'?'memory_peer_engines':'memory_peer_catalog'):'memory_ask_peer',arguments:{peer_id:id,question:q,engine:q===undefined?undefined:engine}}})+'\n'
    const output=execFileSync(process.execPath,['--input-type=module','-e',`import {serve} from '${new URL('../dist/mcp.js',import.meta.url).href}';await serve(undefined,true)`],{env:env(side),cwd:root,input,encoding:'utf8'})
    const {result}=JSON.parse(output)
    return result.isError?'DENIED':result.content[0].text
  }
  async function pair(person,title,persistent=false){
    const id=cards.find(c=>c.title===title).id
    const host=start('host',`console.log(await peer('${persistent?'invite-persistent':'invite'}',['${id}'],'${person}',undefined,true))`)
    const code=(await host.read()).slice(5)
    assert.match(code,persistent?/^mp3:/:/^mp2:/)
    const join=()=>start(person,"console.log(await peer('connect',[],'author',undefined,true))")
    const guest=join();guest.send(code)
    const pin=await host.read();assert.match(pin,/^VERIFY /);assert.equal(await guest.read(),pin)
    assert.deepEqual(list(person),[])
    host.send(pin.replace('VERIFY','SEND'))
    const success=persistent?'PERSISTENT':'BOUND'
    assert.equal(await guest.read(),success);assert.equal(await host.read(),success)
    const grant=list('host').find(x=>x.label===person)
    const remote=JSON.parse(mcp(person,'memory_peers').content[0].text)[0]
    assert.equal(remote.label,'author')
    assert.equal(grant.until===0,persistent)
    assert.equal(remote.until===0,persistent)
    assert.doesNotMatch(JSON.stringify([list(person),grant,remote]),/secret|127\.0|projects\/|FakeSensitive/)
    const serve=async()=>{
      const p=start('host',`await servePeer('${grant.id}',true,true)`)
      assert.equal(await p.read(),'READY')
      return p
    }
    const server=await serve()
    const replay=join();replay.send(code);assert.equal(await replay.read(),'FAILED')
    return {id:remote.id,grant:grant.id,server,serve}
  }
  const alice=await pair('alice','Orchid'),bob=await pair('bob','Cedar',true)
  assert.equal(mcp('host','memory_peers').content[0].text,'[]')
  assert.equal(mcp('alice','memory_peers',{}, {MEMPOOL_COLLAB:'0'}).isError,true)
  assert.equal(ask('bob',alice.id,'Orchid'),'DENIED')
  assert.deepEqual(JSON.parse(ask('alice',alice.id)),{titles:['Orchid']})
  assert.deepEqual(JSON.parse(ask('bob',bob.id)),{titles:['Cedar']})
  assert.equal(ask('bob',alice.id),'DENIED')
  assert.equal(mcp('alice','memory_peer_catalog',{peer_id:alice.id},{MEMPOOL_COLLAB:'0'}).isError,true)
  assert.throws(()=>mem('alice',['colleague','ask',alice.id],'x'.repeat(513)),/512/)
  assert.match(ask('alice',alice.id,'DeltaRouter'),/Orchid/)
  assert.match(ask('alice',alice.id,'DeltaRouter','local-bm25'),/local-bm25[\s\S]+Orchid/)
  assert.match(ask('alice',alice.id,'DeltaRouter','sag2-jev'),/未授权 Zev/)
  assert.equal(ask('alice',alice.id,'Orchid','shell'),'DENIED')
  assert.equal(mem('host',['colleague','zev-on',alice.grant]),'OK')
  assert.equal(list('host').find(r=>r.id===alice.grant).peerZev,true)
  mem('host',['colleague','zev-off',alice.grant])
  const options=JSON.parse(ask('alice',alice.id,undefined,'list'))
  assert.ok(options.includes('local-bm25'))
  assert.ok(!options.includes('sag2-jev'))
  assert.ok(options.includes('auto'))
  assert.equal(mem('host',['colleague','engines-set',alice.grant,'--engine','local-bm25']),'OK')
  assert.deepEqual(JSON.parse(ask('alice',alice.id,undefined,'list')),['auto','basic','local-bm25'])
  assert.match(ask('alice',alice.id,'DeltaRouter','local-bm25,xerj'),/未使用 xerj/)
  const entry=list('host').find(r=>r.id===alice.grant).history[0]
  assert.deepEqual(entry.used,['local-bm25'])
  assert.deepEqual(entry.skipped,['xerj'])
  assert.deepEqual(entry.rankings['local-bm25'],entry.ranked)
  assert.equal(entry.outcome,'hit')
  assert.ok(entry.ms>=0)
  const body=JSON.stringify({id:entry.id,question:'脱敏问题 Cookie: HiddenCanary',expected:'Orchid'})
  const add=()=>mem('host',['colleague','eval',alice.grant],body)
  assert.equal(add(),'OK')
  assert.throws(add)
  const saved=fs.readFileSync(path.join(root,'host','peer-eval',alice.grant,entry.id+'.json'),'utf8')
  assert.doesNotMatch(saved,/HiddenCanary|FakeSensitive/)
  assert.equal(JSON.parse(saved).expected,'Orchid')
  assert.throws(()=>mem('host',['colleague','engines-set',alice.grant,'--engine','sag2-jev']))
  assert.equal(mem('host',['colleague','engines-set',alice.grant,'--engine','local-bm25,sag2']),'OK')
  const payload=Buffer.alloc(140000,0xdb)
  fs.writeFileSync(path.join(root,'fixture.bin'),payload)
  async function transfer(person,id,server){
    const sender=start(person,`console.log(await sendFile('${id}',process.cwd()+'/fixture.bin',true))`)
    assert.equal(await sender.read(),'SAVED')
    const line=await server.read()
    assert.match(line,/^RECEIVED /)
    const dest=JSON.parse(line.slice(9))
    assert.ok(dest.startsWith(path.join(root,'Downloads','Mempool')+path.sep))
    assert.deepEqual(fs.readFileSync(dest),payload)
    return dest
  }
  assert.equal(fs.existsSync(path.join(root,'Downloads')),false)
  const firstFile=await transfer('alice',alice.id,alice.server)
  const waiting=list('host').find(r=>r.id===alice.grant)
  assert.equal(waiting.expired,false)
  assert.equal(waiting.canSend,false)
  const receiver=start('alice',`await servePeer('${alice.id}',true,true)`)
  assert.equal(await receiver.read(),'READY')
  const filesOnly=list('host').find(r=>r.id===alice.grant)
  assert.equal(filesOnly.canSend,true);assert.equal(filesOnly.canAsk,false)
  assert.equal(ask('host',alice.grant,'Orchid'),'DENIED')
  const returned=await transfer('host',alice.grant,receiver)
  assert.notEqual(returned,firstFile)
  assert.deepEqual(fs.readFileSync(firstFile),payload)
  await receiver.stop()
  const first=ask('alice',alice.id,'Orchid')
  assert.match(first,/DeltaRouter/);assert.doesNotMatch(first,/FakeSensitive|OtherRoute/)
  assert.doesNotMatch(ask('alice',alice.id,'Cedar'),/OtherRoute/)
  // Simulate stale LAN coordinates without touching a real binding.
  const binding=path.join(root,'bob','colleagues',bob.id+'.json')
  const original=JSON.parse(fs.readFileSync(binding,'utf8'))
  fs.writeFileSync(binding,JSON.stringify({...original,port:1}))
  assert.match(ask('bob',bob.id,'Cedar'),/OtherRoute/)
  assert.deepEqual(JSON.parse(fs.readFileSync(binding,'utf8')),original)
  await alice.server.stop()
  assert.equal(ask('alice',alice.id,'Orchid'),'DENIED')
  const restarted=await alice.serve()
  assert.match(ask('alice',alice.id,'Orchid'),/DeltaRouter/)
  write('Orchid','Orchid now uses NewRoute')
  assert.deepEqual(JSON.parse(ask('alice',alice.id)),{titles:[]})
  assert.doesNotMatch(ask('alice',alice.id,'Orchid'),/DeltaRouter|NewRoute/)
  const lookupVisible=()=>JSON.parse(mem('alice',['mcp'],JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/list'})+'\n')).result.tools.some(t=>t.name==='memory_backend_lookup')
  assert.equal(lookupVisible(),false)
  assert.match(ask('alice',null,'Cedar'),/本地 Skill.*无需开启协作/)
  mem('host',['colleague','scope-all',alice.grant])
  write('订单数据库字段','订单数据库字段使用 OrderSchema')
  write('Discard','Discard secret')
  fs.writeFileSync(path.join(dir,'Discard.md'),'---\ntitle: Discard\nstatus: deprecated\n---\nDiscard secret')
  const all=JSON.parse(ask('alice',alice.id)).titles
  assert.deepEqual(all.sort(),['Cedar','Orchid','订单数据库字段'].sort())
  assert.match(ask('alice',alice.id,'Orchid'),/NewRoute/)
  assert.deepEqual(JSON.parse(ask('bob',bob.id)).titles,['Cedar'])
  mem('alice',['colleague','backend-on',alice.id])
  assert.equal(lookupVisible(),true)
  assert.match(ask('alice',null,'订单数据库字段 123456789 Cookie: HiddenCanary'),/OrderSchema/)
  assert.match(ask('alice',null,'天气预报'),/无匹配/)
  const log=list('host').find(c=>c.id===alice.grant).history
  assert.ok(log.some(e=>e.hits.includes('订单数据库字段')))
  assert.doesNotMatch(JSON.stringify(log),/123456789|HiddenCanary|FakeSensitive|NewRoute|OrderSchema/)
  mem('alice',['colleague','backend-off',alice.id])
  assert.equal(lookupVisible(),false)
  assert.match(ask('alice',null,'订单数据库字段'),/未开启/)
  mem('host',['colleague','scope-selected',alice.grant])
  assert.deepEqual(JSON.parse(ask('alice',alice.id)),{titles:[]})
  assert.doesNotMatch(ask('alice',alice.id,'Cedar'),/OtherRoute/)
  function put(rel,body){
    const dest=path.join(root,'alice',rel)
    fs.mkdirSync(path.dirname(dest),{recursive:true})
    fs.writeFileSync(dest,body)
  }
  put('projects/mobile/id/changes/Coral.md','---\ntitle: Coral\nstatus: active\n---\nCoral uses CoralRouter')
  put('active/mobile/id/TASK.md','---\npinned_cards: []\n---\nQuartz uses QuartzRouter')
  put('active/mobile/id/injected.md','Injected never leak this')
  put('archive/unscoped/claude/one.md','Nebula follows RemoteTrail\nCookie: NeverLeak')
  mem('alice',['personal','save'],'Saffron uses CopperRoute')
  assert.equal(ask('host',alice.grant,'Nebula'),'DENIED')
  mem('alice',['colleague','scope-layers',alice.id,'--card','project','--card','personal','--card','hot','--card','cold'])
  const reverse=start('alice',`await servePeer('${alice.id}',true)`)
  assert.equal(await reverse.read(),'READY')
  assert.match(mcp('host','memory_peers').content[0].text,/alice/)
  const reply=ask('host',alice.grant,'Nebula')
  assert.match(reply,/RemoteTrail/);assert.doesNotMatch(reply,/NeverLeak/)
  assert.match(ask('host',alice.grant,'Quartz'),/QuartzRouter/)
  assert.match(ask('host',alice.grant,'Saffron'),/CopperRoute/)
  assert.match(ask('host',alice.grant,'Coral'),/CoralRouter/)
  assert.doesNotMatch(ask('host',alice.grant,'Injected'),/never leak/)
  mem('alice',['colleague','scope-layers',alice.id,'--card','hot'])
  assert.doesNotMatch(ask('host',alice.grant,'Nebula'),/RemoteTrail/)
  assert.match(ask('host',alice.grant,'Quartz'),/QuartzRouter/)
  mem('alice',['colleague','scope-none',alice.id])
  assert.equal(ask('host',alice.grant,'Quartz'),'DENIED')
  await reverse.stop()
  mem('host',['colleague','scope-all',alice.grant])
  assert.match(ask('alice',alice.id,'Orchid'),/NewRoute/)
  await bob.server.stop()
  // Advance only the heartbeat clock. Keep real TLS and loopback discovery.
  mem('bob',['colleague','scope-layers',bob.id,'--card','hot'])
  const watcher=start('bob',`const interval=global.setInterval;global.setInterval=(fn,ms)=>interval(fn,ms===15000?400:ms);await servePeer('${bob.id}',true)`)
  assert.match(await watcher.read(),/^OFFLINE /)
  const hostFile=path.join(root,'host','colleagues',bob.grant+'.json')
  fs.writeFileSync(hostFile,JSON.stringify({...JSON.parse(fs.readFileSync(hostFile)),host:'192.168.0.9'}))
  bob.server=await bob.serve()
  assert.equal(await watcher.read(),'READY')
  await watcher.stop()
  mem('bob',['colleague','scope-none',bob.id])
  assert.match(ask('bob',bob.id,'Cedar'),/OtherRoute/)
  mem('host',['colleague','remove',bob.grant])
  const revoked=start('host',`console.log(await sendFile('${bob.grant}',process.cwd()+'/fixture.bin',true))`)
  assert.equal(await revoked.read(),'FAILED')
  assert.equal(ask('bob',bob.id),'DENIED')
  assert.equal(ask('bob',bob.id,'Cedar'),'DENIED')
  const f=path.join(root,'alice','colleagues',alice.id+'.json')
  assert.equal(fs.statSync(f).mode&0o777,0o600)
  fs.writeFileSync(f,JSON.stringify({...JSON.parse(fs.readFileSync(f)),until:1}))
  assert.equal(mcp('alice','memory_peers').content[0].text,'[]')
  assert.equal(ask('alice',alice.id,'Orchid'),'DENIED')
  await restarted.stop();await bob.server.stop()
  for(const client of ['codex','claude']){
    const id=cards.find(c=>c.title==='Cedar').id
    const host=start('host',`console.log(await peer('offer',['${id}'],undefined,undefined,true))`)
    const guest=start('carol',`console.log(await peer('join',[],undefined,'${client}',true,'right'))`)
    guest.send((await host.read()).slice(5))
    const pin=await host.read()
    assert.equal(await guest.read(),pin)
    host.send(pin.replace('VERIFY','SEND'))
    assert.equal(await guest.read(),'DIRECT')
    assert.equal(await host.read(),'SENT')
    const read=session_id=>client==='codex'
      ? mcp('carol','memory_wakeup',{cwd:root,auto_pack:false},{CODEX_THREAD_ID:session_id}).content[0].text
      : mem('carol',['hook','user-prompt-submit'],JSON.stringify({hook_event_name:'UserPromptSubmit',cwd:root,session_id}))
    assert.doesNotMatch(read('wrong'),/OtherRoute/)
    assert.match(read('right'),/OtherRoute/)
    assert.doesNotMatch(read('right'),/OtherRoute/)
  }
})

test('胶囊输入无效连接码时给出明确原因，不回显码或产生投放',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'invalid-code-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  for(const args of [['peer','join','--target-client','codex','--target-session','demo'],['colleague','connect','demo']]){
    assert.throws(()=>execFileSync(process.execPath,[cli,...args],{cwd:root,input:'mp1:incomplete-private-code\n',encoding:'utf8',stdio:'pipe',env:{HOME:root,MEMPOOL_HOME:root,PATH:process.env.PATH}}),e=>{
      assert.equal(e.stdout.trim(),'FAILED CODE')
      assert.doesNotMatch(e.stderr,/private-code/)
      return true
    })
  }
  assert.deepEqual(fs.readdirSync(root),[])
})

test('局域网发现拒绝错误配对密钥',async t=>{
  const {randomBytes}=await import('node:crypto')
  const {respond,rediscover}=await import('../dist/peer-discovery.js')
  const ip='127.0.0.1', key=randomBytes(32)
  t.after(respond(ip,50712,key,()=>true))
  assert.equal(await rediscover(ip,randomBytes(32)),undefined)
  assert.deepEqual(await rediscover(ip,key),{host:ip,port:50712})
})
