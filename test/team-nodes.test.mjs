import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

test('local defaults, isolated tasks, skill binding, repair budgets and matched test feedback',async t=>{
 const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'nodes-')))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 process.env.MEMPOOL_HOME=dir
 process.env.CODEX_HOME=dir
 const skill=path.join(dir,'skills','demo-tracker')
 fs.mkdirSync(skill,{recursive:true})
 fs.writeFileSync(path.join(skill,'SKILL.md'),'local content never exported')
 const {team,teamNodes,teamReceipt,teamActivity}=await import('../dist/team.js')
 const get=()=>teamNodes('default')
 const p=await get()
 assert.equal(p.jira,'')
 assert.ok(p.skills.includes('demo-tracker'))
 await assert.rejects(teamNodes('default',{...p,fixes:4}))
 await assert.rejects(teamNodes('default',{...p,jira:'../escape'}))
 await assert.rejects(teamNodes('default',{...p,onFailure:'repair',fixes:0}))
 await teamNodes('default',{...p,fixes:1,onFailure:'repair',review:'antigravity',jira:'demo-tracker',password:'NEVER'})
 assert.doesNotMatch(fs.readFileSync(path.join(dir,'team-nodes.json'),'utf8'),/NEVER|content/)
 await assert.rejects(teamNodes('default',p))
 for(const [n,failure] of ['code','environment','config'].entries()){
  const id=String(n).repeat(32)
  const call=(action,args={})=>team(id,{action,...args})
  const {job}=await call('start',{repo:dir,title:'sample',branch:'dev-sample'})
  const task=job.id
  assert.equal(job.route.review,'agy')
  const policy=await teamNodes(task)
  await teamNodes(task,{...policy,review:'claude'})
  assert.equal((await get()).review,'antigravity')
  const branch=await call('record',{task,by:'agy',step:'design-1',evidence:'sample'})
  assert.equal(branch.delivery[0].skill,'demo-tracker')
  await assert.rejects(teamNodes(task,policy))
  const f=path.join(dir,'team-routes',id+'.json')
  const doc=JSON.parse(fs.readFileSync(f,'utf8'))
  doc.job.stage='done'
  fs.writeFileSync(f,JSON.stringify(doc))
  const sha='e'.repeat(40)
  const receipt=()=>teamReceipt([task,'12','2',sha],{data:{id:12,pipeline_id:2,pipeline_run_status:'running',pipeline_run_des:'agent-mempool '+task+' '+sha},step_status:[{env_level:'test',step_name:'应用发布-test',status:'success'}]})
  await receipt()
  const args={task,run:'12',failure,sha,evidence:'observed'}
  await assert.rejects(call('feedback',{...args,run:'10'}))
  const result=await call('feedback',args)
  await assert.rejects(call('feedback',args))
  if(failure==='code'){
   assert.equal(result.next.agent,'codex')
   assert.equal(result.job.repairs,1)
   const cr=await call('record',{task,by:'codex',step:result.next.step,evidence:'retested'})
   const pause=await call('record',{task,by:'claude',step:cr.next.step,evidence:'issue',revise:true})
   assert.match(pause.next.paused,/上限/)
  }else assert.match(result.next.paused,/待核对/)
  const timeline=teamActivity(true).find(r=>r.taskID===task)
  assert.equal(timeline.stage,'attention')
  assert.equal(timeline.items.find(i=>i.detail==='sample').actor,'antigravity')
  assert.equal(timeline.items.find(i=>i.detail==='observed').actor,undefined)
  const paused=await call('status')
  await assert.rejects(call('resume',{task,step:'resume-0',evidence:'checked'}))
  const resumed=await call('resume',{task,step:paused.next.step,evidence:'checked'})
  assert.equal(resumed.job.blocked,undefined)
  assert.equal(resumed.job.repairs??0,failure==='code'?1:0)
 }
})

test('cycle stops on environment failure before invoking a reviewer',async()=>{
 const {reviewCycle}=await import('../dist/review-cycle.js')
 let called=0
 const result=await reviewCycle({scope:'sample',develop:async()=>{called++;return 'TESTS_FAILED: environment unavailable'},
  review:()=>assert.fail(),snapshot:()=>assert.fail(),update:()=>{},receipt:async()=>{}})
 assert.equal(result.state,'blocked')
 assert.equal(called,1)
})

test('CLI cycle on a real isolated git tree with scripted reviewers: FIX, retest, two approvals, stale retry refused',{skip:process.platform==='win32'},t=>{
 const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'cli-cycle-')))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const cwd=path.join(dir,'tree')
 fs.mkdirSync(cwd)
 const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim()
 git('init','-qb','dev-test')
 git('-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','--allow-empty','-qm','start')
 const base=git('rev-parse','HEAD'),id='a'.repeat(32),task=id+'-'+'b'.repeat(36)
 fs.mkdirSync(path.join(dir,'team-routes'))
 fs.writeFileSync(path.join(dir,'workbench.enabled'),'on')
 const job={id:task,title:'sample',created:Date.now(),worktree:cwd,repo:cwd,stage:'develop',base,branch:'dev-test',route:{design:'agy',develop:'codex',review:'claude',verify:'agy'},log:[]}
 fs.writeFileSync(path.join(dir,'team-routes',id+'.json'),JSON.stringify({job}))
 const bin=(name,code)=>fs.writeFileSync(path.join(dir,name),'#!'+process.execPath+'\n'+code,{mode:0o700})
 bin('codex',`const fs=require('fs');fs.readFileSync(0);fs.appendFileSync('change.txt','x');console.log('TESTS_PASS: sample test OK')`)
 const reply=`const approve=text=>JSON.stringify({key:text.match(/"key":"([a-f0-9-]+)"/)[1],status:text.includes('+xx')?'PASS':'FIX',reason:'reproducible'})\n`
 bin('claude',reply+`console.log(approve(require('fs').readFileSync(0,'utf8')))`)
 bin('agy',reply+`require('readline').createInterface({input:process.stdin}).on('line',l=>{
  const {id,params}=JSON.parse(l)
  if(id===4) console.log(JSON.stringify({method:'session/update',params:{sessionId:'test',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:approve(params.prompt[0].text)}}}}))
  console.log(JSON.stringify({id,result:{protocolVersion:1,sessionId:'test',models:{currentModelId:'gemini-test'},stopReason:'end_turn'}}))
 })`)
 const run=()=>execFileSync(process.execPath,[path.resolve('dist/cli.js'),'team-cycle',task,'develop-0'],{
  cwd,input:'sample',encoding:'utf8',stdio:'pipe',timeout:15000,env:{...process.env,MEMPOOL_HOME:dir,PATH:dir+path.delimiter+process.env.PATH}})
 const result=JSON.parse(run())
 assert.equal(result.job.stage,'done',JSON.stringify(result.job.cycle))
 assert.deepEqual(result.job.log.map(r=>r.by),['codex','claude','codex','claude','antigravity'])
 assert.equal(git('rev-parse','HEAD'),base)
 assert.throws(run)
})

test('scan only executable adapters, apply a saved role to new sessions and honor a chat override',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roles-'))
 t.after(()=>fs.rmSync(dir,{force:true,recursive:true}))
 const env={...process.env,MEMPOOL_HOME:dir,MEMPOOL_DISCOVERY_HOME:dir}
 const get=(value)=>JSON.parse(execFileSync(process.execPath,['dist/cli.js','team-nodes',value?'save':'get','default'],
   {env,input:value?JSON.stringify(value):'',encoding:'utf8',stdio:'pipe'}))
 const folder=path.join(dir,'.local','bin')
 fs.mkdirSync(folder,{recursive:true})
 assert.deepEqual(get().available,[])
 const stub=name=>fs.writeFileSync(path.join(folder,name+(process.platform==='win32'?'.exe':'')),'unrunnable test stub',{mode:0o700})
 stub('codex');assert.equal(get().suggested,undefined)
 stub('claude')
 const detected=get()
 assert.deepEqual(detected.suggested,{design:'claude',develop:'codex',review:'claude',verify:'claude'})
 assert.throws(()=>get({...detected,assignment:{...detected.suggested,design:'agy'}}))
 stub('agy')
 const chosen={design:'agy',develop:'claude',review:'codex',verify:'agy'}
 assert.throws(()=>get({...detected,assignment:{...chosen,review:'claude'}}))
 assert.throws(()=>get({...detected,assignment:{...chosen,develop:'agy'}}))
 const saved=get({...detected,assignment:{...chosen,secret:'do-not-save'}})
 assert.deepEqual(saved.assignment,chosen)
 const code=`import {team} from './dist/team.js'
 const task=await team('1'.repeat(32),{action:'start',repo:process.cwd(),title:'Trial',branch:'dev-sandbox'})
 const override=await team('2'.repeat(32),{action:'choose',design:'codex'})
 console.log(JSON.stringify([task.job.route,override.route]))`
 const result=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',env}))
 assert.deepEqual(result,[chosen,{...chosen,design:'codex'}])
 const raw=fs.readFileSync(path.join(dir,'team-nodes.json'),'utf8')
 assert.ok(!raw.includes('do-not-save')&&!raw.includes('available')&&!raw.includes(dir))
 assert.equal(get({...saved,assignment:null}).assignment,undefined)
})
