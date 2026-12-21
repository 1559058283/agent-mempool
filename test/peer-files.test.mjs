import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {prepareFile,validate,receiveFile} from '../dist/peer-files.js'
test('file drops reject unsafe names, oversized offers, secrets and symlinks',t=>{
  for(const name of ['../a','a/b','a\\x','NUL.txt','x.exe:stream','a\u202eb','.env','credentials.json','abc.key'])assert.throws(()=>validate({name,bytes:1}))
  for(const bytes of [-1,0,1.1,16*1024*1024+1])assert.throws(()=>validate({name:'test',bytes}))
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'share-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.writeFileSync(path.join(dir,'SKILL.md'),'example')
  if(process.platform==='darwin')assert.equal(prepareFile(dir).header.name,path.basename(dir)+'.zip')
  if(process.platform==='darwin'){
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
