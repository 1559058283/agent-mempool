import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {local,locked,replace,redactLocal} from './store.js'

type Entry={id:string,at:number,agent:string,session:string,query:string,scope:string,ms:number,failed:boolean,
  hits:{title:string,summary:string}[],gold?:string[]}
const clean=(s:unknown,n=160)=>typeof s==='string'?redactLocal(s).replace(/\s+/g,' ').trim().slice(0,n):''
function read(file:string):Entry[]{
  return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):[]
}
async function update(change:(rows:Entry[])=>void){
  const file=local('search-history.json')
  for(let i=0;;i++){
    try{return await locked(file,()=>{
      const rows=read(file)
      change(rows)
      replace(file,JSON.stringify(rows.slice(0,100)))
    })}catch(e:any){
      if(e.code!=='EEXIST'||i>=5)throw e
      await sleep(10*(i+1))
    }
  }
}
export async function trackSearch(args:any,agent:string|undefined,run:()=>Promise<any>){
  const at=Date.now()
  let result,failed=true
  try{ result=await run();failed=false;return result }
  finally{
    try{
      const items=Array.isArray(result)?result:result?.hits??[]
      const hits=items.map((h:any)=>({title:clean(h.title||h.path||h.id),summary:clean(h.summary||h.body||h.snippet,180)}))
      const row={id:randomUUID(),at,ms:Date.now()-at,failed,hits,agent:clean(agent,48)||'未知应用',
        session:clean(args.session_id||(/claude/i.test(agent??'')?process.env.CLAUDE_SESSION_ID:/codex/i.test(agent??'')?process.env.CODEX_THREAD_ID:undefined),100)||'会话未知',
        scope:args.scope==='personal'?'个人库':'项目库',query:clean(args.query,300)}
      await update(rows=>{rows.unshift(row)})
    }catch{ /* Audit failures must not change the search response. */ }
  }
}
export async function searchHistory(id?:string,labels?:string){
  if(id)await update(rows=>{
    const row=rows.find(r=>r.id===id)
    if(!row||row.failed||typeof labels!=='string'||labels.length>8192)throw Error('无法标注这条查询')
    row.gold=[...new Set(labels.split('|').map(v=>clean(v)).filter(Boolean))]
  })
  const entries=read(local('search-history.json'))
  let titles:Map<string,string>|undefined
  if(entries.some(r=>/codex/i.test(r.agent)&&r.session!=='会话未知')){
    try {titles=(await import('./import-library.js')).indexedTitles()} catch { /* Session IDs remain usable offline. */ }
  }
  const rows=entries.map(row=>{
    const title=/codex/i.test(row.agent)?clean(titles?.get(row.session),80):''
    const session=title?title+' · '+row.session:row.session
    const gold=row.gold??[]
    const top=new Set(row.hits.slice(0,3).map(h=>h.title))
    const recall=gold.length?gold.filter(t=>top.has(t)).length/gold.length:null
    const outcome=row.failed?'failed':row.hits.length?'found':'empty'
    return {...row,session,recall,outcome}
  })
  const scores=rows.flatMap(r=>r.recall===null?[]:[r.recall])
  const hits=rows.filter(r=>r.outcome==='found').length
  const errors=rows.filter(r=>r.failed).length
  const percent=scores.length?Math.round(100*scores.reduce((a,b)=>a+b,0)/scores.length):null
  const stats={total:rows.length,found:hits,empty:rows.length-hits-errors,failed:errors,labeled:scores.length,recall:percent}
  const recall=percent===null?'待标注':percent+'%'
  return {caption:rows.length+' 次查询 · 有结果 '+hits+' · 失败 '+errors,metric:'Recall@3 '+recall+' · 已标注 '+scores.length+' 题',stats,rows}
}
