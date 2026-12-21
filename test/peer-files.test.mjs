import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {prepareFile,validate} from '../dist/peer-files.js'
test('file drops reject unsafe names, oversized offers, secrets and symlinks',t=>{
  for(const name of ['../a','a/b','a\\x','NUL.txt','x.exe:stream','a\u202eb','.env','credentials.json','abc.key'])assert.throws(()=>validate({name,bytes:1}))
  for(const bytes of [-1,0,1.1,16*1024*1024+1])assert.throws(()=>validate({name:'test',bytes}))
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'share-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  fs.writeFileSync(path.join(dir,'SKILL.md'),'example')
  if(process.platform==='darwin')assert.equal(prepareFile(dir).header.name,path.basename(dir)+'.zip')
  fs.symlinkSync('SKILL.md',path.join(dir,'link'))
  assert.throws(()=>prepareFile(dir))
  fs.unlinkSync(path.join(dir,'link'))
  fs.writeFileSync(path.join(dir,'.env'),'fixture')
  assert.throws(()=>prepareFile(dir))
})
