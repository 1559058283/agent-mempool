import {existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {terms} from './evidence.js'
import {redact,localSettings} from './store.js'
import {retrieve} from './search/registry.js'
import {excerpt,selectContext,type SharedNote} from './a2a-context.js'

export const choices=['basic','local-bm25','minisearch','fts5','xerj','sag2','hybrid','sag2-jev']
export function engineName(value:unknown){
  if(typeof value!=='string'||!choices.includes(value))throw Error('不支持的检索方式')
  return value
}
function cloudReady(){return process.env.MEMPOOL_JEV_CLOUD==='allow' && !!process.env.ZLEAP_API_KEY}
export async function capabilities(zev=false){
  const list=['basic','local-bm25']
  if(process.env.MEMPOOL_LOCAL_SEARCH_ONLY==='1')return list
  const installed=(file:string)=>existsSync(join(homedir(),'.local/share/agent-mempool',file))
  if(installed('search-js-v1/node_modules/minisearch'))list.push('minisearch')
  try{if(process.getBuiltinModule?.('node:sqlite'))list.push('fts5')}catch{}
  if(installed('sag2-v1/venv/bin/python')){
    list.push('sag2','hybrid')
    if(zev&&(process.env.MEMPOOL_JEV_PORT||cloudReady()))list.push('sag2-jev')
  }
  try {
    const base=new URL(localSettings().search?.xerj_url??'http://127.0.0.1:9200')
    if(base.hostname==='127.0.0.1'&&base.protocol==='http:'&&!base.username&&!base.password){
      const r=await fetch(new URL(base.port==='9200'?'/_facts':'/v1/health',base),{signal:AbortSignal.timeout(600),redirect:'error'})
      await r.body?.cancel()
      if(r.ok)list.push('xerj')
    }
  }catch{}
  return list
}
export async function sharedSearch(notes:SharedNote[],q:string,engine:string,zev:boolean){
  if(engine==='basic')return selectContext(notes,q)
  const fallback=(reason:string)=>{
    const answer=selectContext(notes,q)
    return {...answer,result:reason+' · 已用关键词检索\n'+answer.result}
  }
  if(engine==='sag2-jev'&&!zev)return fallback('分享方未授权 Zev')
  try{
    if(!(await capabilities(zev)).includes(engine))return fallback('分享端未启用 '+engine)
    const words=[...new Set(terms(q))]
    if(!words.length)return fallback('请提供检索词')
    // Limit plugin input to short passages from the current grant. Never return index text.
    const docs=notes.map((note,index)=>{
      const lines=redact(excerpt(note,words,1600)).split('\n')
      return {index,path:note.path??'',title:redact(note.title),lines,words:terms(lines.join(' '))}
    }).filter(d=>d.lines[0] && (engine!=='xerj'||d.path))
    if(!docs.length)return fallback('没有可用索引')
    if(engine.includes('sag2')||engine==='hybrid'){
      const keys=new Set(words)
      const weight=docs.map(d=>new Set(d.words.filter(w=>keys.has(w))).size)
      docs.sort((a,b)=>weight[b.index]-weight[a.index])
      docs.splice(64)
      if(!weight[docs[0].index])return fallback('没有匹配的候选')
    }
    const hits=async(name:string)=>{
      const r=await retrieve(docs,q,8,name,true)
      return [...r.scores.values()].sort((a,b)=>b.score-a.score).map(x=>x.index)
    }
    const groups=engine==='hybrid'?await Promise.all([hits('local-bm25'),hits('sag2')]):[await hits(engine)]
    const rank=new Map<number,number>()
    for(const group of groups) group.forEach((i,k)=>rank.set(i,(rank.get(i)??0)+1/(60+k)))
    const ids=[...rank.keys()].sort((a,b)=>rank.get(b)!-rank.get(a)!).slice(0,3)
    if(!ids.length)return fallback(engine+' 未命中')
    const selected=ids.map(i=>notes[docs[i].index])
    const text=selected.map(n=>excerpt(n,words,Math.floor(1800/selected.length))).join('\n\n')
    return {selected,result:'对方电脑 · '+engine+'\n'+redact(text)}
  }catch{return fallback(engine+' 暂不可用')}
}
