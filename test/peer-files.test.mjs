import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {inspectFile,prepareFile,validate,receiveFile} from '../dist/peer-files.js'
test('file drops reject unsafe names, oversized offers, secrets and symlinks',t=>{
  for(const name of ['../a','a/b','a\\x','NUL.txt','x.exe:stream','a\u202eb','.env','credentials.json','abc.key'])assert.throws(()=>validate({name,bytes:1}))
  for(const bytes of [-1,0,1.1,16*1024*1024+1])assert.throws(()=>validate({name:'test',bytes}))
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'share-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.writeFileSync(path.join(dir,'SKILL.md'),'---\nversion: "1.2"\n---\nprivate fixture')
  if(process.platform==='darwin')assert.equal(prepareFile(dir).header.name,path.basename(dir)+'.zip')
  if(process.platform==='darwin'){
    const ticket=inspectFile(dir)
    assert.equal(ticket.version,'1.2')
    assert.equal(ticket.entries,1)
    assert.equal(ticket.sha256,prepareFile(dir).header.sha256)
    assert.equal(ticket.data,undefined)
    assert.ok(!JSON.stringify(ticket).includes('private fixture'))
    const sub=path.join(dir,'docs')
    fs.mkdirSync(sub)
    for(const name of ['NUL.txt','readme.','a\u202eb.txt','bad:name']){
      const item=path.join(sub,name)
      fs.writeFileSync(item,'fixture')
      assert.throws(()=>prepareFile(dir),/16 MiB/)
      fs.unlinkSync(item)
    }
    fs.writeFileSync(path.join(sub,'使用说明.md'),'')
    assert.ok(prepareFile(dir).header.bytes>0)
  }
  fs.symlinkSync('SKILL.md',path.join(dir,'link'))
  assert.throws(()=>prepareFile(dir))
  fs.unlinkSync(path.join(dir,'link'))
  fs.writeFileSync(path.join(dir,'.env'),'fixture')
  assert.throws(()=>prepareFile(dir))
})

test('retry receipt is bound to the sender and bytes, without overwriting a local edit',async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'mp-receipt-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  t.mock.method(os,'homedir',()=>home)
  const file=path.join(home,'demo.txt')
  fs.writeFileSync(file,'demo')
  const ticket=inspectFile(file)
  const confirmed=[],saved=[]
  t.mock.method(console,'log',text=>saved.push(text))
  const socket={setTimeout(){},write(){},end(text){confirmed.push(JSON.parse(text))},async *iterator(){yield 'ZGVtbw==\n'}}
  const send=(id,offer=ticket,check=()=>{})=>receiveFile(socket,offer,check,id)
  await assert.rejects(send('a',{...ticket,transfer:'../out'}))
  await assert.rejects(send('a',{...ticket,sha256:'0'.repeat(64)}))
  let checks=0
  await assert.rejects(send('a',ticket,()=>{if(++checks===3)throw Error('revoked')}),/revoked/)
  const inbox=path.join(home,'Downloads','Mempool')
  assert.deepEqual(fs.readdirSync(inbox),[])
  assert.deepEqual(confirmed,[])
  await send('a');await send('a')
  assert.equal(saved.length,1)
  assert.deepEqual(confirmed,['SAVED','SAVED'])
  const dest=JSON.parse(saved[0].slice('RECEIVED '.length))
  assert.equal(fs.readFileSync(dest,'utf8'),'demo')
  fs.writeFileSync(dest,'edit')
  await assert.rejects(send('a'))
  assert.equal(fs.readFileSync(dest,'utf8'),'edit')
  await send('b')
  assert.equal(fs.readdirSync(inbox).length,2)
  fs.unlinkSync(dest)
  fs.symlinkSync(file,dest)
  await assert.rejects(send('a'))
  assert.equal(confirmed.length,3)
})

test('auto-receive rejects interrupted data and revocation during transfer',async()=>{
  const offer={op:'file',name:'sample.txt',bytes:1}
  const socket={setTimeout(){},write(line){assert.equal(line,'"ACCEPT"\n')},async *iterator(){yield 'YQ==\n'}}
  let checked=0
  await assert.rejects(receiveFile(socket,offer,()=>{if(++checked===2)throw Error('revoked')}),/revoked/)
  assert.equal(checked,2)
  await assert.rejects(receiveFile({...socket,async *iterator(){yield 'YQ'}},offer,()=>{}),/16 MiB/)
})

test('auto-receive preserves 512 MiB of free disk space',async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'mp-disk-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  t.mock.method(os,'homedir',()=>home)
  t.mock.method(fs,'statfsSync',()=>({bavail:131072,bsize:4096}))
  const socket={setTimeout(){},write(){},async *iterator(){yield 'YQ==\n'}}
  await assert.rejects(receiveFile(socket,{op:'file',name:'sample.txt',bytes:1},()=>{}),/16 MiB/)
  assert.deepEqual(fs.readdirSync(path.join(home,'Downloads','Mempool')),[])
})

test('one directory per binding, repeated names are numbered and retries stay unique',async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'inbox-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  t.mock.method(os,'homedir',()=>home)
  t.mock.method(console,'log',()=>{})
  const file=path.join(home,'report.txt')
  fs.writeFileSync(file,'a')
  const socket={setTimeout(){},write(){},end(){},async *iterator(){yield 'YQ==\n'}}
  const send=(id,ticket=inspectFile(file))=>receiveFile(socket,ticket,()=>{},id,'林/../同事')
  const inbox=path.join(home,'Downloads','Mempool')
  await send('a')
  const ticket=inspectFile(file)
  await send('a',ticket);await send('a',ticket)
  const folders=fs.readdirSync(inbox)
  assert.equal(folders.length,1)
  const dir=path.join(inbox,folders[0])
  assert.deepEqual(fs.readdirSync(dir).sort(),['report (2).txt','report.txt'])
  await send('b')
  assert.equal(fs.readdirSync(inbox).length,2)
  fs.renameSync(dir,dir+'-old')
  fs.symlinkSync(home,dir,'dir')
  await assert.rejects(send('a'))
})
