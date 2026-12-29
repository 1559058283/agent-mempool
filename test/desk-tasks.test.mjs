import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'inbox-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const env={PATH:process.env.PATH,HOME:root,USERPROFILE:root,MEMPOOL_HOME:root}
  function call(args,input='',ok=true){
    const r=spawnSync(process.execPath,[resolve('dist/cli.js'),...args],{input,encoding:'utf8',cwd:root,env,timeout:12000})
    if(!ok){assert.notEqual(r.status,0);return}
    assert.equal(r.status,0,r.stderr)
    return JSON.parse(r.stdout)
  }
  const tasks=(action='list',row,input,ok)=>call(['desk-tasks',action,...(row?[row.id,row.revision]:[])],input,ok)?.items
  return {root,tasks,call}
}
test('offline inbox: no Git, credentials, enabled workbench, active agent or project required',t=>{
  const {root,tasks}=fixture(t)
  const file=join(root,'desk-tasks.json')
  assert.deepEqual(tasks(),[])
  assert.equal(existsSync(file),false)
  tasks('add',null,'  ',false)
  tasks('add',null,'a'.repeat(121),false)
  const [a]=tasks('add',null,'核对审核界面')
  assert.equal(a.state,'todo')
  const [b]=tasks('active',a)
  assert.equal(b.state,'active')
  tasks('trash',a,'',false)
  const [c]=tasks('rename',b,'检查工作流 Bearer token-canary')
  assert.doesNotMatch(readFileSync(file,'utf8'),/token-canary/)
  const [d]=tasks('trash',c)
  assert.ok(d.trashed)
  tasks('done',d,'',false)
  const [e]=tasks('restore',d)
  assert.equal(e.state,'active')
  assert.ok(!e.trashed)
  assert.equal(tasks('done',e)[0].state,'done')
  assert.equal(tasks('todo',tasks()[0])[0].state,'todo')
  writeFileSync(file,'{broken')
  tasks('add',null,'a',false)
  assert.equal(readFileSync(file,'utf8'),'{broken')
})

test('optional collaboration: exact task and acceptance state, no session scan when disabled',t=>{
  const {root,tasks,call}=fixture(t)
  const sid='a'.repeat(32),task=sid+'-'+randomUUID()
  const job={id:task,title:'设计检查',created:Date.now()-9*86400000,log:[],stage:'done',route:{},receipt:{
    title:'已部署 · 等待人工验收',state:'deployed',checked:Date.now(),at:Date.now(),run:'2',sha:'0'.repeat(40)}}
  mkdirSync(join(root,'team-routes'))
  writeFileSync(join(root,'team-routes',sid+'.json'),JSON.stringify({job}))
  assert.deepEqual(tasks(),[])
  call(['desk','on'])
  const [row]=tasks()
  assert.equal(row.state,'attention')
  tasks('trash',row,'',false)
  assert.equal(call(['desk','task',task]).sessions[0].taskID,task)
  call(['desk','task','bad-id'],'',false)
  const save=()=>writeFileSync(join(root,'team-routes',sid+'.json'),JSON.stringify({job}))
  job.receipt.title='测试环境已部署'
  save()
  const [done]=tasks()
  assert.equal(done.state,'done')
  tasks('trash',done)
  job.receipt.checked+=1000;job.receipt.at+=1000
  job.receipt.acceptance=false // A v0.7.2 receipt had no explicit flag.
  save()
  assert.equal(tasks()[0].trashed,true)
  job.receipt.state='failed'
  job.receipt.title='流水线未通过'
  save()
  const [retry]=tasks()
  assert.equal(retry.trashed,false)
  assert.equal(retry.state,'attention')
  tasks('trash',done,'',false)
  call(['desk','off'])
  assert.deepEqual(tasks(),[])
})
