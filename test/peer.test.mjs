import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url))
const peer=new URL('../dist/peer.js',import.meta.url).href
test('one-off TLS peer handoff: verify, revoke, redact, scope, no replay', {timeout:20000},async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'peer-')),repo=path.join(home,'repo')
  const env=side=>({HOME:home,MEMPOOL_HOME:path.join(home,side),PATH:process.env.PATH,MEMPOOL_DISCOVERY_HOME:home})
  const children=[]
  t.after(()=>{for(const p of children)if(p.exitCode===null)p.kill();fs.rmSync(home,{recursive:true,force:true})})
  execFileSync('git',['init','-q',repo])
  const dir=path.join(home,'sender','projects','demo','id','changes')
  fs.mkdirSync(dir,{recursive:true})
  const write=(name,text)=>fs.writeFileSync(path.join(dir,name+'.md'),'---\ntitle: '+name+'\nstatus: active\n---\n'+text)
  write('A','VisibleLine\nCookie: FakeSensitiveData')
  write('B','UnselectedLine')
  const mem=(side,args,input='')=>execFileSync(process.execPath,[cli,...args],{env:env(side),cwd:repo,encoding:'utf8',input,stdio:'pipe'})
  const id=JSON.parse(mem('sender',['a2a','catalog'])).find(c=>c.title==='A').id
  function start(side){
    const args=side==='sender'?['offer',[id]]:['join',[],repo,'codex']
    const code="import {peer} from '"+peer+"';try{console.log(await peer(..."+JSON.stringify([...args,...Array(4-args.length).fill(null),true])+"))}catch{console.log('FAILED')}"
    const p=spawn(process.execPath,['--input-type=module','-e',code],{env:env(side),cwd:repo})
    children.push(p)
    const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
    return {read:async()=> (await lines.next()).value,send:s=>p.stdin.write(s+'\n')}
  }
  const sender=start('sender'),link=(await sender.read()).slice(5)
  const bad=start('receiver')
  bad.send(link.replace(/:[\w-]{43}$/,':'+ 'Z'.repeat(43)))
  assert.equal(await bad.read(),'FAILED')
  const receiver=start('receiver')
  receiver.send(link)
  const pin=await receiver.read()
  assert.match(pin,/^VERIFY [0-9a-f]{8}$/)
  assert.equal(await sender.read(),pin)
  assert.ok(!fs.existsSync(path.join(home,'receiver','active')))
  sender.send(pin.replace('VERIFY','SEND'))
  assert.equal(await receiver.read(),'RECEIVED')
  assert.equal(await sender.read(),'SENT')
  const again=start('receiver')
  again.send(link)
  assert.equal(await again.read(),'FAILED')
  const wake=client=>mem('receiver',['mcp'],JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name:'memory_wakeup',arguments:{client,cwd:repo,auto_pack:false}}})+'\n')
  assert.doesNotMatch(wake('claude'),/VisibleLine/)
  const first=wake('codex')
  assert.match(first,/VisibleLine/)
  assert.doesNotMatch(first,/UnselectedLine|FakeSensitiveData/)
  assert.doesNotMatch(wake('codex'),/VisibleLine/)
  const old=start('sender'),next=start('receiver')
  next.send((await old.read()).slice(5))
  const verify=await old.read()
  write('A','new content')
  old.send(verify.replace('VERIFY','SEND'))
  assert.equal(await old.read(),'FAILED')
  assert.match(await next.read(),/^VERIFY/)
  assert.equal(await next.read(),'FAILED')
})
