import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('reject invalid release before any download',()=>{
  assert.equal(spawnSync('bash',['scripts/update.sh','--help']).status,2)
})
for(const success of [false,true]) test('bundle swap '+(success?'success':'rollback'),t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'upgrade-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const app=path.join(home,'Mempool Community.app'),stage=path.join(home,'stage')
  fs.mkdirSync(path.join(app,'Contents'),{recursive:true})
  fs.writeFileSync(path.join(app,'version'),'old')
  fs.mkdirSync(stage);fs.writeFileSync(path.join(stage,'version'),'new')
  const result=spawnSync('bash',['-c',`source scripts/swap.sh
    plutil(){ echo org.mempool.community; }
    start_checked(){ return ${success?0:1}; }
    swap_app "$1" "$2"`,'test',app,stage])
  assert.equal(result.status,success?0:1)
  assert.equal(fs.readFileSync(path.join(app,'version'),'utf8'),success?'new':'old')
  assert.ok(!fs.readdirSync(home).some(name=>name.startsWith('.mempool-previous.')))
  assert.ok(!fs.existsSync(path.join(home,'.mempool-update.lock')))
})
