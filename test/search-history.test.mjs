import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
test('MCP 检索审计分开未命中、失败、未标注、遗漏与重复结果',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'usage-'))
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
 process.env.MEMPOOL_HOME=root
 const env={...process.env,HOME:root,CODEX_THREAD_ID:'demo-thread',CODEX_HOME:root}
 fs.writeFileSync(path.join(root,'session_index.jsonl'),JSON.stringify({id:'demo',thread_name:'试用记录'}))
 const cli=(args,input='')=>execFileSync(process.execPath,args,{input,env,encoding:'utf8'})
 const args={scope:'personal',cwd:root,query:'example Bearer demo-private'}
 const input=[{method:'initialize',params:{clientInfo:{name:'Codex'}}},...['','demo'].map(query=>({method:'tools/call',params:{name:'memory_search',arguments:{...args,scope:query?'personal':'project',cwd:query?root:path.join(root,'missing'),session_id:query||'other'}}}))].map((o,id)=>JSON.stringify({jsonrpc:'2.0',id,...o})).join('\n')+'\n'
 const response=cli(['dist/cli.js','mcp'],input).trim().split('\n').map(s=>JSON.parse(s).result)
 assert.equal(response[1].isError,true)
 assert.equal(response[2].content[0].text,'[]')
 const {trackSearch,searchHistory}=await import('../dist/search-history.js')
 const first=JSON.parse(cli(['dist/cli.js','search-history']))
 assert.equal(first.rows[0].agent,'Codex')
 assert.equal(first.rows[0].session,'试用记录 · demo')
 assert.equal(first.rows[1].failed,true)
 assert.match(first.metric,/待标注/)
 assert.deepEqual(first.stats,{total:2,found:0,empty:1,failed:1,labeled:0,recall:null})
 assert.deepEqual(first.rows.map(row=>row.outcome),['empty','failed'])
 await assert.rejects(searchHistory(first.rows[1].id,'A'))
 await trackSearch(args,'Claude',async()=>({hits:['A','A','B','C'].map(title=>({title,summary:'Cookie: demo-private'}))}))
 const id=(await searchHistory()).rows[0].id
 const report=await searchHistory(id,'A|C|A')
 assert.equal(report.rows[0].recall,0.5)
 const labeled=await searchHistory(first.rows[0].id,'A')
 assert.match(labeled.metric,/25%/)
 assert.deepEqual(labeled.stats,{total:3,found:1,empty:1,failed:1,labeled:2,recall:25})
 assert.equal(labeled.rows[0].outcome,'found')
 assert.equal((await searchHistory(id,'')).rows[0].recall,null)
 if(fs.existsSync('windows/bridge.mjs')){
  const back=JSON.parse(cli(['--optimize-for-size','windows/bridge.mjs'],JSON.stringify({op:'history',id,text:'A|B'})+'\n'))
  assert.equal(back.data.rows[0].recall,1)
  const burst=[{op:'history'},{op:'history',id,text:'B|C'},{op:'history',id:first.rows[1].id,text:'A'},{op:'history'}]
  const replies=cli(['windows/bridge.mjs'],burst.map(m=>JSON.stringify(m)).join('\n')+'\n').trim().split('\n').map(s=>JSON.parse(s))
  assert.deepEqual(replies.map(r=>r.kind),['history','history','error','history'])
  assert.equal(replies[0].data.saved,undefined)
  assert.equal(replies[1].data.saved,id)
  assert.equal(replies[2].data,'historyLabel')
  assert.deepEqual(replies[3].data.rows[0].gold,['B','C'])
 }
 for(let i=0;i<101;i++)await trackSearch(args,'test',async()=>[])
 assert.equal((await searchHistory()).rows.length,100)
 assert.doesNotMatch(fs.readFileSync(path.join(root,'search-history.json'),'utf8'),/demo-private/)
 assert.doesNotMatch(JSON.stringify(report),/demo-private/)
})
