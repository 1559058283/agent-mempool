import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'

test('local receipt keeps acceptance separate from a verified test release and never stores the envelope',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'receipt-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  process.env.MEMPOOL_HOME=root
  const id='a'.repeat(32),task=id+'-'+'b'.repeat(36),sha='c'.repeat(40)
  const runfile=path.join(root,'team-routes',id+'.json')
  fs.mkdirSync(path.dirname(runfile))
  const job={id:task,created:Date.now(),title:'demo',route:{},log:[],stage:'review'}
  const save=()=>fs.writeFileSync(runfile,JSON.stringify({job}))
  const body={data:{id:45,pipeline_id:12,pipeline_run_status:'running',pipeline_run_des:'agent-mempool '+task+' '+sha,private:'OMIT'},
    step_status:[{env_level:'test',step_name:'应用发布-test',status:'success'},
      {env_level:'test',status:'100-test-confirmButton'}]}
  const post=(v=body,run='45')=>spawnSync(process.execPath,['dist/cli.js','desk','receipt',task,run,'12',sha],
    {encoding:'utf8',input:JSON.stringify(v)})
  save()
  assert.notEqual(post().status,0)
  fs.writeFileSync(path.join(root,'workbench.enabled'),'on')
  assert.notEqual(post().status,0)
  job.stage='done';save()
  assert.notEqual(post({...body,data:{...body.data,pipeline_run_des:'wrong'}}).status,0)
  assert.notEqual(post({...body,step_status:[{...body.step_status[0],env_level:'prod'}]}).status,0)
  assert.equal(post().status,0)
  assert.equal(post().status,0)
  assert.notEqual(post({...body,data:{...body.data,id:44}},'44').status,0)
  assert.notEqual(post({...body,step_status:[{...body.step_status[0],status:'running'}]}).status,0)
  const saved=fs.readFileSync(runfile,'utf8')
  assert.doesNotMatch(saved,/OMIT|step_status/)
  assert.equal(JSON.parse(saved).job.stage,'done')
  const {teamActivity}=await import('../dist/team.js')
  assert.equal(teamActivity()[0].items.length,2)
  assert.match(teamActivity()[0].summary,/已部署.*等待人工验收/)
})
