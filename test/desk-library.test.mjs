import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'

test('desktop note list and lookup are local, skip superseded entries, and never read arbitrary paths',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'mempool-library-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,['dist/cli.js','desk-library',...args],{
    env:{...process.env,MEMPOOL_HOME:root},stdio:'pipe'
  }))
  assert.deepEqual(run('notes'),[])
  const dir=path.join(root,'projects','store','changes')
  fs.mkdirSync(dir,{recursive:true})
  const file=path.join(dir,'guide.md')
  const record=(body,status='active')=>fs.writeFileSync(file,'---\ntitle: Shipping\nstatus: '+status+'\n---\n# Note\n**'+body+'**')
  record('Checkpoint')
  const [item]=run('notes')
  assert.equal(item.repo,'store')
  assert.equal(item.path,undefined)
  assert.match(run('detail',item.id).body,/Checkpoint/)
  assert.throws(()=>run('detail',file))
  record('Changed')
  assert.throws(()=>run('detail',item.id))
  record('Retired','deprecated')
  assert.deepEqual(run('notes'),[])
  assert.equal(fs.existsSync(path.join(root,'workbench.enabled')),false)
})
