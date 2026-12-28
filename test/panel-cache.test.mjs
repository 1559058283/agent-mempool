import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {panelResolver} from '../dist/panel-cache.js'
import {workingRepo} from '../dist/store.js'

test('panel reuses Git identity until repository or remote changes',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'panel-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  let calls=0
  const resolve=panelResolver(cwd=>{calls++;return workingRepo(cwd)})
  assert.equal(resolve(dir),undefined)
  assert.equal(calls,0)
  execFileSync('git',['init','-q',dir])
  const first=resolve(dir)
  assert.ok(first)
  assert.equal(resolve(dir),first)
  assert.equal(calls,1)
  execFileSync('git',['-C',dir,'remote','add','origin','https://example.invalid/new.git'])
  assert.equal(resolve(dir).name,'new')
  assert.equal(calls,2)
})

test('HUD skips Git on inaccessible paths and finds worktrees from nested sessions',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hud-resolve-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const nested=path.join(dir,'notes')
  fs.mkdirSync(nested)
  let calls=0
  const resolve=panelResolver(cwd=>{calls++;return {root:cwd}})
  assert.equal(resolve(nested),undefined)
  assert.equal(resolve(path.join(dir,'missing')),undefined)
  fs.writeFileSync(path.join(dir,'.git'),'gitdir: ../repo/.git/worktrees/example')
  const stat=fs.lstatSync
  const deny=t.mock.method(fs,'lstatSync',(file,...args)=>{
    if(path.basename(file)==='.git')throw Object.assign(new Error('access denied'),{code:'EPERM'})
    return stat(file,...args)
  })
  assert.equal(resolve(nested),undefined)
  deny.mock.restore()
  assert.equal(calls,0)
  assert.equal(resolve(nested).root,nested)
  assert.equal(calls,1)
})

test('unchanged preview reused, replacement and hard links invalidate it',async t=>{
  const {panelPreviews}=await import('../dist/panel.js')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'preview-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=path.join(dir,'item.jsonl')
  let calls=0
  const read=panelPreviews(()=>{calls++;return {text:fs.readFileSync(file,'utf8')}})
  fs.writeFileSync(file,'old')
  assert.equal(read({file}).text,'old')
  assert.equal(read({file}).text,'old')
  assert.equal(calls,1)
  fs.writeFileSync(file+'.new','new')
  fs.renameSync(file+'.new',file)
  assert.equal(read({file}).text,'new')
  fs.linkSync(file,file+'.link')
  assert.equal(read({file}),undefined)
})

test('one HUD worker separates usage and library frames',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'worker-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const pool=path.join(home,'.mempool')
  const env={HOME:home,PATH:process.env.PATH,MEMPOOL_HOME:pool,MEMPOOL_DISCOVERY_HOME:home}
  const cli=path.resolve('dist/cli.js')
  const output=execFileSync(process.execPath,[cli,'panel-activity','--stdio'],{env,cwd:home,encoding:'utf8',input:'library\nrefresh\nlibrary\n',timeout:30000})
  const frames=output.trim().split('\n')
  assert.equal(frames.length,3)
  assert.ok(JSON.parse(frames[1]).compact)
  for(const line of [frames[0],frames[2]]){
    assert.ok(line.startsWith('library\t'))
    assert.deepEqual(JSON.parse(line.slice(8)).bookmarks,[])
  }
})
