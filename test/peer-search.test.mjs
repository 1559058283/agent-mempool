import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import {createServer} from 'node:http'
const home=process.env.MEMPOOL_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'mp-remote-'))
delete process.env.MEMPOOL_JEV_CLOUD
delete process.env.MEMPOOL_JEV_PORT
delete process.env.XERJ_API_KEY
const {capabilities,sharedSearch}=await import('../dist/peer-search.js')
const note={hash:'demo',path:'projects/demo/changes/hello.md',title:'Test',lines:['NeonQuartz uses DeltaRouter.','Bearer fakeprivatevalue']}
test.after(()=>fs.rmSync(home,{recursive:true,force:true}))
test('只用对方启用的引擎，Xerj 命中仅限已授权路径，云端授权独立',async t=>{
 let scored=0
 const server=createServer(async(req,res)=>{
   res.setHeader('content-type','application/json')
   if(req.url==='/v1/health')return res.end('{}')
   let text=''
   for await(const chunk of req)text+=chunk
   assert.doesNotMatch(text,/fakeprivatevalue|private-sentinel/)
   if(req.url==='/v1/systemone'){
     scored++
     const {questions,model}=JSON.parse(text)
     const answers=Object.fromEntries(Object.keys(questions).map(id=>[id,{type:'noul',noul:0.91}]))
     return res.end(JSON.stringify({answers,model}))
   }
   res.end(JSON.stringify({hits:[{path:'projects/private.md',score:100,body:'private-sentinel'},{path:note.path,score:2,body:'private-sentinel'}]}))
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(()=>server.close())
 const port=server.address().port
 fs.writeFileSync(path.join(home,'config.yaml'),'search:\n  xerj_url: http://127.0.0.1:'+port+'\n')
 process.env.MEMPOOL_JEV_PORT=String(port)
 process.env.MEMPOOL_LOCAL_SEARCH_ONLY='1'
 assert.deepEqual(await capabilities(true),['basic','local-bm25'])
 process.env.MEMPOOL_LOCAL_SEARCH_ONLY='0'
 assert.ok(!(await capabilities()).includes('sag2-jev'))
 assert.match((await sharedSearch([note],'NeonQuartz','sag2-jev',false)).result,/未授权/)
 assert.equal(scored,0)
 const other={hash:'other',title:'Different',lines:['unrelated']}
 const mixed=await sharedSearch([other,note],'NeonQuartz','local-bm25,xerj',false)
 assert.deepEqual(mixed.used,['local-bm25','xerj'])
 assert.deepEqual(mixed.rankings.xerj,['demo'])
 assert.deepEqual(mixed.selected,[note])
 assert.doesNotMatch(mixed.result,/fakeprivatevalue|private-sentinel/)
 const automatic=await sharedSearch([note],'NeonQuartz','auto',true)
 assert.ok(automatic.used.includes('local-bm25'))
 assert.equal(scored,0)
 for(const bad of ['sag2,sag2-jev','xerj,xerj','local-bm25,bogus'])await assert.rejects(sharedSearch([note],'NeonQuartz',bad,true))
 const engines=await capabilities(true)
 assert.ok(engines.includes('xerj'))
 for(const engine of engines){
   if(engine==='sag2-jev'&&!fs.existsSync(path.join(os.homedir(),'.local/share/agent-mempool/sag2-v1/tokenizer')))continue
   const {result}=await sharedSearch([note],'NeonQuartz',engine,true)
   assert.match(result,/DeltaRouter/,engine)
   if(engine!=='basic')assert.ok(result.includes('对方电脑 · '+engine),result)
   assert.doesNotMatch(result,/fakeprivatevalue|private-sentinel/)
   if(engine==='sag2-jev')assert.ok(scored>0)
   t.diagnostic(engine+' verified')
 }
})
