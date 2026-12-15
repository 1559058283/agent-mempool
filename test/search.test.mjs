import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const home=process.env.MEMPOOL_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'search-'))
execFileSync('git',['init','-q',home])
const {registerSearch,searchEngines}=await import('../dist/search/registry.js')
const {searchReport,findMemories}=await import('../dist/recall.js')
const r={name:'demo',root:home,id:'short',fullId:'long'}
const dir=path.join(home,'projects','demo','short','changes')
fs.mkdirSync(dir,{recursive:true})
const make=(name,body,status='active')=>fs.writeFileSync(path.join(dir,name+'.md'),'---\nstatus: '+status+'\ntitle: '+name+'\n---\n'+body)
make('A','动画提交、轮询和审核\nNeonQuartz uses DeltaRouter.\nBearer fakeprivatevalue')
make('B','DeltaRouter calls VelaGateway.')
make('private','hidden_note','deprecated')
test.after(()=>fs.rmSync(home,{force:true,recursive:true}))
test('分词命中但原句不连续时保留命中行',async()=>{
  const result=await searchReport(r,'动画提交和轮询',false,3,'local-bm25')
  assert.match(result.hits[0].summary,/L5-.*动画提交、轮询/)
  assert.doesNotMatch(result.hits[0].summary,/fakeprivatevalue/)
})
test('注册与去重、保留扩展证据、localOnly 永不调用插件',async()=>{
  let calls=0
  registerSearch('fixture',({docs})=>{
    calls++
    const index=docs.findIndex(d=>d.title==='B')
    return [{index,line:1,score:0.3,hop:1},{index,line:1,score:0.9,hop:1}]
  })
  assert.throws(()=>registerSearch('fixture',()=>[]))
  const hits=await findMemories(r,'NeonQuartz',false,3,false,'fixture')
  assert.equal(hits.length,1)
  assert.equal(hits[0].score,0.9)
  assert.equal(hits[0].hop,1)
  assert.match(hits[0].summary,/L5-L5 DeltaRouter/)
  await findMemories(r,'NeonQuartz',false,3,true,'fixture')
  assert.equal(calls,1)
  await assert.rejects(searchReport(r,'x',false,3,'missing'))
})
test('异常回退与严格评测分离，不允许插件越界',async()=>{
  registerSearch('bad',()=>[{index:1000,score:1}])
  const result=await searchReport(r,'NeonQuartz',false,3,'bad')
  assert.equal(result.used,'local-bm25')
  assert.ok(result.fallback)
  await assert.rejects(searchReport(r,'NeonQuartz',false,3,'bad',true))
})
test('注册任意本地可执行文件，传输前脱敏且排除废弃卡',async()=>{
  const config=path.join(home,'config.yaml')
  const source=`let s='';process.stdin.on('data',b=>s+=b).on('end',()=>{
    if(s.includes('fakeprivatevalue')||s.includes('hidden_note'))process.exit(2)
    console.log(JSON.stringify([{index:JSON.parse(s).documents.findIndex(d=>d.title==='A'),score:8,line:2}]))
  })`
  fs.writeFileSync(config,JSON.stringify({search:{engine:'custom',plugins:{custom:[process.execPath,'-e',source]}}}))
  assert.ok(searchEngines().includes('custom'))
  const result=await searchReport(r,'NeonQuartz',false,3,undefined,true)
  assert.equal(result.used,'custom')
  assert.equal(result.hits[0].score,16)
  fs.unlinkSync(config)
})
test('可选官方 SAG2 插件的两跳回放',async t=>{
  if(!fs.existsSync(path.join(os.homedir(),'.local/share/agent-mempool/sag2-v1/venv/bin/python'))) return t.skip('未安装独立 SAG2 环境')
  const result=await searchReport(r,'NeonQuartz',false,3,'sag2',true)
  assert.ok(result.hits.some(x=>x.title==='B'&&x.hop===1&&x.summary.includes('VelaGateway')))
})
for(const engine of ['minisearch','fts5']) test(engine+' 中英文、空查询及隔离',async t=>{
  if(engine==='minisearch'&&!fs.existsSync(path.join(os.homedir(),'.local/share/agent-mempool/search-js-v1/node_modules/minisearch')))return t.skip('未安装 MiniSearch')
  if(engine==='fts5'&&Number(process.versions.node.split('.')[0])<23)return t.skip('需要 node:sqlite')
  for(const query of ['动画提交','NeonQuartz','轮询 " OR *']){
    const report=await searchReport(r,query,false,3,engine,true)
    assert.equal(report.used,engine)
    assert.equal(report.hits[0].title,'A')
    assert.doesNotMatch(JSON.stringify(report),/fakeprivatevalue/)
  }
  for(const query of ['hidden_note','!!!'])assert.deepEqual((await searchReport(r,query,false,3,engine,true)).hits,[])
})
test('Jev 独立开关、官方客户端本机协议、401 只试一次、断线回退',async t=>{
  const base=path.join(os.homedir(),'.local/share/agent-mempool/sag2-v1')
  if(!fs.existsSync(path.join(base,'tokenizer'))||!fs.readdirSync(path.join(base,'tokenizer')).some(n=>n.length===40))return t.skip('未安装分词表')
  const {createServer}=await import('node:http')
  delete process.env.MEMPOOL_JEV_CLOUD
  delete process.env.MEMPOOL_JEV_PORT
  process.env.ZLEAP_API_KEY='private-sentinel'
  const run=(strict=true)=>searchReport(r,'NeonQuartz',false,3,'sag2-jev',strict)
  await assert.rejects(run())
  let denied=false,count=0
  const server=createServer(async(req,res)=>{
    count++
    let text=''
    for await(const chunk of req)text+=chunk
    assert.equal(req.url,'/v1/systemone')
    assert.equal(req.headers.authorization,'Bearer local')
    assert.doesNotMatch(text,/fakeprivatevalue|hidden_note|private-sentinel/)
    if(denied){res.writeHead(401);res.end();return}
    const {questions,model}=JSON.parse(text)
    assert.ok(Object.keys(questions).length)
    const answers=Object.fromEntries(Object.keys(questions).map(id=>[id,{type:'noul',noul:0.91}]))
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({answers,model}))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();delete process.env.MEMPOOL_JEV_PORT;delete process.env.ZLEAP_API_KEY})
  process.env.MEMPOOL_JEV_PORT=String(server.address().port)
  assert.ok((await run()).hits.length&&count>0)
  denied=true;count=0
  await assert.rejects(run());assert.equal(count,1)
  await new Promise(resolve=>server.close(resolve))
  assert.equal((await run(false)).used,'local-bm25')
})
test('单卡 YAML 残缺不影响其他笔记，错误内容不泄露',async()=>{
  const file=path.join(dir,'broken.md')
  fs.writeFileSync(file,'---\nstatus: active\ntitle: [unclosed\n---\nNeonQuartz leaked')
  try {
    const {hits}=await searchReport(r,'NeonQuartz',false,3,'local-bm25',true)
    assert.deepEqual(hits.map(h=>h.title),['A'])
  } finally {fs.unlinkSync(file)}
})
test('诊断不触发第三方插件、远程 Xerj 或 Jev，严格模式不伪装回退',async()=>{
  const file=path.join(home,'config.yaml')
  const sentinel=path.join(home,'called')
  fs.writeFileSync(file,JSON.stringify({search:{xerj_url:'https://example.invalid',plugins:{
    dry:[process.execPath,'-e','require("fs").writeFileSync('+JSON.stringify(sentinel)+',"1")']
  }}}))
  try{
    const {diagnosis}=await import('../dist/search/doctor.js')
    const checks=await diagnosis()
    for(const name of ['xerj','dry','sag2-jev'])assert.equal(checks.find(r=>r.name===name).state,'not-probed')
    assert.equal(checks.find(r=>r.name==='local-bm25').state,'passed')
    assert.ok(!fs.existsSync(sentinel))
    const cmd=['dist/cli.js','search-engines','--check','--json']
    const list=JSON.parse(execFileSync(process.execPath,cmd,{env:{...process.env,MEMPOOL_LOCAL_SEARCH_ONLY:'1'}}))
    assert.ok(list.filter(c=>c.name!=='local-bm25').every(c=>c.state==='disabled'))
  }finally{fs.unlinkSync(file)}
})
test('短时复用仅保留运行时，删除和替换的卡片不再召回',async t=>{
  if(!fs.existsSync(path.join(os.homedir(),'.local/share/agent-mempool/sag2-v1/venv/bin/python')))return t.skip('未安装 SAG2')
  const stop=(await import('../dist/search/registry.js')).enableSessionReuse()
  const query=async()=> (await searchReport(r,'ZincLime',false,3,'sag2',true)).hits
  try{
    make('mutable','ZincLime FirstRecord')
    assert.match((await query())[0].summary,/FirstRecord/)
    make('mutable','ZincLime SecondRecord')
    assert.match((await query())[0].summary,/SecondRecord/)
    make('mutable','ZincLime SecondRecord','deprecated')
    assert.deepEqual(await query(),[])
  }finally{stop();fs.rmSync(path.join(dir,'mutable.md'),{force:true})}
})
test('分词进程空闲释放，异常输出和启动失败能结束请求',async()=>{
  const {pythonWorker}=await import('../dist/search/worker.js')
  const worker=pythonWorker([process.execPath,'-e',"process.stdin.on('data',()=>console.log('[]'))",'--'],50)
  assert.deepEqual(await worker.request('test'),[])
  await new Promise(resolve=>setTimeout(resolve,120))
  assert.equal(worker.closed,true)
  await assert.rejects(worker.request('x'))
  for(const cmd of [['/nonexistent/worker'],[process.execPath,'-e',"console.log('invalid')",'--']]){
    const broken=pythonWorker(cmd)
    await assert.rejects(broken.request('{}'))
    assert.equal(broken.closed,true)
  }
})
test('中文问句中的通用词不挡住正文，完整字段不能用相似字段冒充',async()=>{
  make('formal','处理退款时检查订单是否已关闭。\naccount.start 记录注册时间')
  try{
    const hits=(await searchReport(r,'请问处理退款需要什么？',false,3,'local-bm25',true)).hits
    assert.match(hits[0].summary,/处理退款时检查/)
    const concise=await searchReport(r,'处理退款需要什么',false,3,'local-bm25',true)
    assert.match(concise.hits[0].summary,/处理退款时检查/)
    registerSearch('approx',({docs})=>[0,1].map(hop=>({index:docs.findIndex(d=>d.title==='formal'),score:1,hop,line:2})))
    assert.deepEqual((await searchReport(r,'account.end',false,3,'approx',true)).hits,[])
    assert.match((await searchReport(r,'account.start',false,3,'approx',true)).hits[0].summary,/注册时间/)
  } finally {fs.unlinkSync(path.join(dir,'formal.md'))}
})
