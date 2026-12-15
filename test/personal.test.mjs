import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import {fileURLToPath} from 'node:url'
const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url))
test('个人库 · 无 Git 首次归档、预览绑定、分批提炼、审批隔离、按需唤醒、增量复用',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'first-library-'))
 const pool=path.join(home,'pool')
 const env={HOME:home,MEMPOOL_DISCOVERY_HOME:home,MEMPOOL_HOME:pool,PATH:process.env.PATH,MEMPOOL_ENABLE_LLM:'0'}
 const run=async(...args)=>JSON.parse((await promisify(execFile)(process.execPath,[cli,...args],{cwd:home,env})).stdout)
 const mem=(...args)=>run('personal',...args)
 async function input(args,data){
   const result=await new Promise((ok,fail)=>{const p=execFile(process.execPath,[cli,...args],{cwd:home,env},(err,out)=>err?fail(err):ok(out));p.stdin.end(data)})
   return JSON.parse(result)
 }
 const mcp=async name=>JSON.parse((await input(['mcp'],JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name,arguments:{cwd:home,scope:'personal',query:'退款流水'}}})+'\n')).result.content[0].text)
 const sent=[]
 let invalid=true
 const server=http.createServer(async(req,res)=>{
   let buf='';for await (const chunk of req)buf+=chunk
   const data=JSON.parse(buf).messages[1].content;sent.push(data)
   const line=Number(data.match(/L(\d+) /)[1])
   const row={title:'退款流水',body:'按订单查退款流水',line:invalid?99999:line}
   res.end(JSON.stringify({choices:[{message:{content:JSON.stringify([row])}}],usage:{prompt_tokens:41,completion_tokens:7}}))
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>{server.close();fs.rmSync(home,{recursive:true,force:true})})
 assert.equal((await mem()).notes.length,0)
 const file=path.join(home,'.claude/projects/demo/one.jsonl')
 fs.mkdirSync(path.dirname(file),{recursive:true})
 const add=content=>fs.appendFileSync(file,JSON.stringify({type:'user',cwd:home,message:{role:'user',content}})+'\n')
 add('退款流水如何核对？\nCookie: sensitive-cookie-example\n<environment_context>noise-item</environment_context>')
 const prepare=()=>mem('prepare','--session',file)
 const cold=await prepare()
 assert.equal(cold.cold,1);assert.equal(cold.model,'');assert.doesNotMatch(cold.preview,/sensitive-cookie|noise-item/)
 await assert.rejects(mem('compress',cold.ref))
 fs.writeFileSync(path.join(pool,'config.yaml'),JSON.stringify({llm:{providers:[{model:'mock',base_url:'http://127.0.0.1:'+server.address().port,api_key:'test-key-canary'}]}}))
 env.MEMPOOL_ENABLE_LLM='1'
 const plan=await mem()
 assert.equal(plan.limit,20000)
 await mem('budget','1')
 await assert.rejects(mem('compress',plan.ref));assert.equal(sent.length,0)
 await mem('budget','20000')
 assert.match(plan.model,/mock/);assert.doesNotMatch(JSON.stringify(plan),/test-key-canary/)
 await assert.rejects(mem('compress',cold.ref));assert.equal(sent.length,0)
 await assert.rejects(mem('compress',plan.ref));assert.equal((await mem()).remaining,1)
 invalid=false
 const drafts=await mem('compress',plan.ref)
 assert.equal(drafts.used,96)
 assert.equal(sent[1],plan.preview);assert.equal(drafts.notes[0].approved,false);assert.match(drafts.notice,/48/)
 assert.deepEqual(await mcp('memory_search'),[])
 await mem('approve',drafts.notes[0].id)
 assert.equal((await mcp('memory_search')).length,1)
 const wake=await input(['mcp'],JSON.stringify({id:2,jsonrpc:'2.0',method:'tools/call',params:{name:'memory_wakeup',arguments:{cwd:home,scope:'personal',query:'退款流水'}}})+'\n')
 assert.match(wake.result.content[0].text,/按订单查退款流水/)
 assert.deepEqual(await run('a2a','catalog'),[])
 assert.equal((await prepare()).remaining,0)
 add('本次新内容 '+Array.from({length:1500},(_,i)=>'记录'+i).join('\n'))
 const inc=await prepare()
 assert.ok(inc.remaining>=2);assert.doesNotMatch(inc.preview,/退款流水/)
 const more=await mem('compress',inc.ref)
 assert.equal(more.notes.length,1);assert.equal(more.remaining,inc.remaining-1)
 await mem('reject',drafts.notes[0].id)
 assert.deepEqual(await mcp('memory_search'),[])
 const note=await input(['personal','save'],'手写说明\nBearer PrivateCanary45678')
 assert.doesNotMatch(JSON.stringify(note),/PrivateCanary/)
 assert.equal(note.notes[0].approved,true)
})

test('个人库全量扫描超过 100 条，跳过内部会话，跨过大文件头，多选仅归档所选',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'inventory-'))
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
 const dir=path.join(home,'.codex','sessions')
 fs.mkdirSync(dir,{recursive:true})
 const env={HOME:home,MEMPOOL_HOME:path.join(home,'pool'),MEMPOOL_DISCOVERY_HOME:home,PATH:process.env.PATH}
 const run=async(args,input='')=>JSON.parse(await new Promise((ok,fail)=>{
   const p=execFile(process.execPath,[cli,'personal',...args],{cwd:home,env},(err,out)=>err?fail(err):ok(out));p.stdin.end(input)
 }))
 for(let n=0;n<104;n++){
   const meta={type:'session_meta',payload:{id:String(n),cwd:home,originator:n===0?'guardian':'cli',padding:n===1?'z'.repeat(530000):''}}
   const message={type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'样例 '+n+'\nCookie: CanaryLeakXYZ'}]}}
   fs.writeFileSync(path.join(dir,n+'.jsonl'),JSON.stringify(meta)+'\n'+JSON.stringify(message)+'\n')
 }
 const list=await run(['scan'])
 assert.equal(list.length,103)
 assert.doesNotMatch(JSON.stringify(list),/CanaryLeakXYZ/)
 assert.equal((await run(['status'])).cold,0)
 const ids=list.slice(0,3).map(r=>r.id)
 assert.deepEqual(await run(['bulk'],JSON.stringify(ids)),ids)
 assert.equal((await run(['status'])).cold,3)
 assert.equal((await run(['prepare-id',ids[0]])).cold,3)
})
