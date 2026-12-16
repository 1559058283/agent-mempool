import {pythonWorker} from './worker.js'
import {mini,fts} from "./local.js"
import {execFile} from 'node:child_process'
import {homedir} from 'node:os'
import {isAbsolute,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {home,local,localSettings,redact} from '../store.js'
import {xerjScores} from '../xerj.js'
import {rank} from './bm25.js'

type Doc={path:string,title:string,lines:string[],words:string[]}
type Hit={index:number,score:number,line?:number,hop?:number}
type Input={docs:Doc[],query:string,top:number}
export type Provider=(input:Input)=>Promise<Hit[]>|Hit[]
const engines=new Map<string,Provider>()
export function registerSearch(name:string,provider:Provider) {
  if(!/^[a-z][a-z0-9-]{0,47}$/.test(name)||name==='auto'||engines.has(name)) throw Error('检索引擎名称无效或重复')
  engines.set(name,provider)
}
registerSearch('local-bm25',({docs,query})=>{
  const ids=new Map(docs.map((d,i)=>[d,i]))
  return rank(docs,query).map(({doc,score})=>({index:ids.get(doc)!,score}))
})
registerSearch('xerj',async({docs,query,top})=>{
  const scores=await xerjScores(query,docs.map(d=>d.path),top)
  if(!scores) throw Error('Xerj unavailable')
  return docs.flatMap((d,index)=>scores.has(d.path)?[{index,score:scores.get(d.path)!}]:[])
})

let worker:ReturnType<typeof pythonWorker>|undefined
let reuse=false
export function enableSessionReuse(){
  reuse=true
  return ()=>{reuse=false;worker?.close();worker=undefined}
}

// Only commands registered by the local user are executable. Queries never become argv.
function stdio(command:string[],jev=false):Provider {
  return ({docs,query,top})=>new Promise<Hit[]>((resolve,reject)=>{
    if(!Array.isArray(command)||!command.every(v=>typeof v==='string')||!command[0]||!isAbsolute(command[0])) throw Error('Invalid plugin')
    const env:Record<string,string>={}
    if(jev){
      const port=process.env.MEMPOOL_JEV_PORT
      if(port&&/^\d{1,5}$/.test(port)&&+port>0&&+port<65536) env.MEMPOOL_JEV_PORT=port
      else if(!port && process.env.MEMPOOL_JEV_CLOUD==='allow' && process.env.ZLEAP_API_KEY)
        env.ZLEAP_API_KEY=process.env.ZLEAP_API_KEY
      else throw Error('Jev 未启用')
      env.MEMPOOL_JEV_MODEL=process.env.MEMPOOL_JEV_MODEL||'Zev-1'
    }
    const payload=JSON.stringify({query:redact(query),top,documents:docs.map(d=>({title:redact(d.title),text:redact(d.lines.join('\n'))}))})
    if(reuse&&command===sagCommand){
      if(!worker||worker.closed)worker=pythonWorker(command)
      worker.request(payload).then(rows=>resolve(rows as Hit[]),reject)
      return
    }
    const child=execFile(command[0],command.slice(1),{cwd:homedir(),timeout:30000,killSignal:'SIGKILL',maxBuffer:1024*1024,
      env:{...env,HOME:homedir(),PATH:'/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin',LANG:'en_US.UTF-8'}},(err,out)=>{
      if(err) return reject(err)
      try {resolve(JSON.parse(out))} catch(e) {reject(e)}
    })
    child.stdin!.on('error',reject).end(payload)
  })
}
function cacheArgs(){
  if(process.env.MEMPOOL_SAG2_CACHE==='off')return []
  try{return ['--cache',local('sag2-cache')]}catch{return []}
}
const sagCommand=[join(homedir(),'.local/share/agent-mempool/sag2-v1/venv/bin/python'),'-I',
  fileURLToPath(new URL('../../integrations/sag2/search.py',import.meta.url)),
  ...cacheArgs()]
registerSearch('sag2',stdio(sagCommand))
registerSearch('sag2-jev',stdio([...sagCommand,'--jev'],true))

registerSearch('minisearch',mini)
registerSearch('fts5',fts)
function plugins() {
  const options=localSettings().search??{}
  const providers=new Map(engines)
  for(const [id,cmd] of Object.entries(options.plugins??{})) {
    if(!/^[a-z][a-z0-9-]{0,47}$/.test(id)||providers.has(id)||id==='auto') throw Error('检索插件名称无效或重复')
    providers.set(id,stdio(cmd as string[]))
  }
  return {providers,options}
}
export function searchEngines() {return ['auto',...plugins().providers.keys()]}

export async function retrieve(docs:Doc[],query:string,top:number,engine?:string,strict=false) {
  const local='local-bm25'
  const input={docs,query,top}
  const run=async(provider:Provider)=>{
    const rows=docs.length&&query.trim()?await provider(input):[]
    if(!Array.isArray(rows)) throw Error('Invalid result')
    const scores=new Map<number,Hit>()
    for(const row of rows) {
      const {index,score,line,hop}=row
      if(!Number.isInteger(index)||!docs[index]||!Number.isFinite(score)||
        (line!==undefined&&(!Number.isInteger(line)||line<1||line>docs[index].lines.length))||
        (hop!==undefined&&(!Number.isInteger(hop)||hop<0))) throw Error('Invalid hit')
      if(!scores.has(index)||scores.get(index)!.score<score) scores.set(index,{index,score,line,hop})
    }
    return scores
  }
  const offline=async(fallback=false)=>({used:local,fallback,scores:await run(engines.get(local)!)})
  if(engine===local) return offline()
  if(process.env.MEMPOOL_LOCAL_SEARCH_ONLY==='1') {
    if(strict) throw Error('仅本地 BM25 模式')
    return offline(true)
  }
  const {providers,options}=plugins()
  const selected=engine??options.engine??local
  const used=selected==='auto'?'xerj':selected
  const provider=providers.get(used)
  if(!provider) throw Error('未注册的检索引擎')
  try {
    const scores=await run(provider)
    // Keep historical Xerj coverage for new, not-yet-indexed notes. Never mix in benchmark mode.
    if(used==='xerj'&&!strict) {
      const bm=await offline()
      if(!scores.size && bm.scores.size) return {...bm,fallback:true}
      for(const [id,hit] of bm.scores) if(!scores.has(id)) scores.set(id,hit)
    }
    return {used,fallback:false,scores}
  } catch {
    if(strict) throw Error('引擎未就绪或返回无效结果')
    return offline(true)
  }
}
