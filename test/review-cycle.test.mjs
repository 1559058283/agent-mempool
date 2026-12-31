import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {reviewCycle,snapshot} from '../dist/review-cycle.js'

const key=s=>s.match(/"key":"([a-f0-9-]+)"/)[1]
async function scenario(verdicts,overrides={}){
 const calls=[],updates=[]
 let round=0
 const result=await reviewCycle({
  scope:'scope',
  develop:async prompt=>{calls.push('codex');if(round)assert.match(prompt,/repair here/);round++;return 'TESTS_PASS: npm test 4 passed'},
  snapshot:()=>({diff:'src/update',digest:String(round)}),
  review:async(agent,s)=>{calls.push(agent);return JSON.stringify({key:key(s),status:verdicts.shift(),reason:'repair here'})},
  update:v=>updates.push(v),receipt:async()=>{},...overrides})
 return {calls,result,updates}
}
test('final review sends fixes back through development, tests and both reviewers',async()=>{
 const {calls,result}=await scenario(['PASS','FIX','PASS','PASS'])
 assert.deepEqual(calls,['codex','claude','antigravity','codex','claude','antigravity'])
 assert.equal(result.state,'ready')
 assert.equal(result.round,2)
})
test('stop on missing tests, verification screen, bad receipts, missing evidence, drift and no-op',async()=>{
 for(const scenarioArgs of [
  [[],{develop:async()=> 'not tested'}],
  [[],{develop:async()=> 'TESTS_FAILED: environment unavailable'}],
  [[],{review:async()=> 'Verification Required'}],
  [[],{review:async()=> '{"key":"wrong","status":"PASS","reason":"OK"}'}],
  [[],{review:async()=>{throw Error('timeout')}}],
  [['NEEDS_INFO']],
  [['FIX'],{snapshot:()=>({diff:'unchanged',digest:'same'})}],
  [['PASS'],{snapshot:()=>({diff:'changed',digest:crypto.randomUUID()})}]
 ]){
  const {result,calls}=await scenario(...scenarioArgs)
  assert.equal(result.state,'blocked')
  assert(!calls.includes('antigravity'))
 }
})
test('three automatic fixes maximum',async()=>{
 const {calls,result}=await scenario(Array(4).fill('FIX'))
 assert.equal(result.state,'blocked')
 assert.equal(calls.filter(c=>c==='codex').length,4)
})
function fixture(t){
 const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'cycle-')))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const cwd=path.join(dir,'sample')
 fs.mkdirSync(cwd)
 const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim()
 git('init','-qb','dev-sample')
 git('-c','user.name=test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','--allow-empty','-qm','base')
 return {dir,cwd,git,base:git('rev-parse','HEAD')}
}
test('new files included without staging, review still valid after staging, rejects sensitive or oversized changes',t=>{
 const {cwd,git,base}=fixture(t), read=()=>snapshot(cwd,'dev-sample',base)
 assert.throws(read,/没有代码/)
 fs.writeFileSync(path.join(cwd,'z.txt'),'already staged')
 git('add','z.txt')
 fs.writeFileSync(path.join(cwd,'a.txt'),'file contents\n')
 const a=read()
 assert.match(a.diff,/file contents/)
 assert.equal(git('diff','--cached','--name-only').trim(),'z.txt')
 git('add','a.txt')
 assert.equal(read().digest,a.digest)
 fs.writeFileSync(path.join(cwd,'a.txt'),'changed after review')
 assert.notEqual(read().digest,a.digest)
 fs.writeFileSync(path.join(cwd,'b.txt'),'x'.repeat(70000))
 assert.throws(read,/64 KB/)
 fs.writeFileSync(path.join(cwd,'b.txt'),'password=abcd9876\n')
 assert.throws(read,/敏感/)
 assert.throws(()=>snapshot(cwd,'other',base),/分支/)
})
test('AGY verification can resume only the missing review against exactly the same patch',async()=>{
 const {result:resume}=await scenario([],{
  review:async(agent,p)=>agent==='claude'?JSON.stringify({key:key(p),status:'PASS',reason:'verified'}):'Verification Required'
 })
 assert.equal(resume.agent,'antigravity')
 assert.match(resume.retry.cr,/verified/)
 const ok=await scenario(['PASS'],{resume,snapshot:()=>({diff:'src/update',digest:'1'})})
 assert.deepEqual(ok.calls,['antigravity'])
 assert.equal(ok.result.state,'ready')
 const changed=await scenario(['PASS'],{resume})
 assert.deepEqual(changed.calls,[])
 assert.equal(changed.result.state,'blocked')
 assert.equal(changed.result.retry,undefined)
})
test('node order, bounded test recovery and explicit pause',async()=>{
 const nodes={review:'antigravity',fixes:1,onFailure:'pause'}
 const {calls,result}=await scenario(['PASS','PASS'],{nodes})
 assert.deepEqual(calls,['codex','antigravity','claude'])
 assert.equal(result.state,'ready')
 let i=0
 const retry=await scenario(['PASS','PASS'],{nodes,develop:async()=>++i===1?'TESTS_FAILED: CODE: regression':'TESTS_PASS: regression',snapshot:()=>({diff:'a',digest:String(i)})})
 assert.equal(retry.result.round,2)
 assert.equal(retry.result.state,'ready')
 assert.equal((await scenario(['FIX'],{nodes:{...nodes,fixes:0}})).result.state,'blocked')
 await assert.rejects(scenario([],{nodes:{...nodes,review:'unknown'}}))
})

test('selected Claude development and repeated Codex checks run both review stages',async()=>{
 const reports=[]
 const out=await reviewCycle({scope:'test',developer:'claude',reviewers:['codex','codex'],update:()=>{},
  develop:async()=> 'TESTS_PASS: checked',
  snapshot:()=>({digest:'version',diff:'+ code'}),
  review:async (who,text)=>{
   assert.equal(who,'codex')
   return JSON.stringify({key:text.match(/"key":"([a-f0-9-]+)"/)[1],status:'PASS',reason:'OK'})
  },receipt:async e=>{reports.push(e.agent)}})
 assert.equal(out.state,'ready')
 assert.deepEqual(reports,['claude','codex','codex'])
})
