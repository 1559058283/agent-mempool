import {existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {terms} from './evidence.js'
import {redact,localSettings} from './store.js'
import {retrieve} from './search/registry.js'
import {excerpt,selectContext,type SharedNote} from './a2a-context.js'

export const localEngines=['local-bm25','minisearch','fts5','xerj','sag2']
export const choices=['basic','auto','hybrid','sag2-jev',...localEngines]
export function engineName(value:unknown){
  if(typeof value!=='string'||value.length>80)throw Error('不支持的检索方式')
  const parts=value.split(',')
  if(!choices.includes(value)&&(parts.some(k=>!localEngines.includes(k)&&k!=='sag2-jev')||
    new Set(parts.map(k=>k==='sag2-jev'?'sag2':k)).size!==parts.length))throw Error('不支持的检索方式')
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
export function permitted(list:string[],allowed=localEngines){
  const available=list.filter(k=>k==='basic'||allowed.includes(k==='sag2-jev'?'sag2':k))
  if(available.includes('sag2')&&available.includes('local-bm25'))available.push('hybrid')
  return ['auto',...available]
}

export async function sharedSearch(notes:SharedNote[],q:string,engine:string,zev:boolean,allowed=localEngines){
  const rankings:Record<string,string[]>={}
  const used:string[]=[], skipped:string[]=[]
  const fallback=(reason:string)=>{
    const answer=selectContext(notes,q)
    return {...answer,rankings,used:[...used,'basic'],skipped,reason,result:reason?reason+' · 已用关键词检索\n'+answer.result:answer.result}
  }
  engineName(engine)
  if(engine==='basic')return fallback('')
  if(engine==='sag2-jev'&&!zev)return fallback('分享方未授权 Zev')
  try{
    const available=permitted(await capabilities(zev),allowed)
    const requested=engine==='auto'?['local-bm25','xerj','sag2'].filter(k=>available.includes(k)):
      engine==='hybrid'?['local-bm25','sag2']:engine.split(',')
    if(!requested.length)return fallback('没有可用的默认引擎')
    const words=[...new Set(terms(q))]
    if(!words.length)return fallback('请提供检索词')
    const docs=notes.map((note,index)=>{
      const lines=redact(excerpt(note,words,1600)).split('\n')
      return {index,path:note.path??'',title:redact(note.title),lines,words:terms(lines.join(' '))}
    }).filter(d=>d.lines[0])
    const hits=async(name:string)=>{
      if(!available.includes(name)||name==='sag2-jev'&&!zev)throw Error()
      let pool=docs
      if(name==='xerj')pool=docs.filter(d=>d.path)
      if(name.startsWith('sag2')){
        const keys=new Set(words)
        const weight=new Map(docs.map(d=>[d.index,new Set(d.words.filter(w=>keys.has(w))).size]))
        pool=docs.slice().sort((a,b)=>weight.get(b.index)!-weight.get(a.index)!).slice(0,64)
        if(!pool.length||!weight.get(pool[0].index))return []
      }
      if(!pool.length)return []
      const r=await retrieve(pool,q,8,name,true)
      return [...r.scores.values()].sort((a,b)=>b.score-a.score).map(x=>pool[x.index].index)
    }
    const groups=await Promise.allSettled(requested.map(hits))
    const rank=new Map<number,number>()
    groups.forEach((group,i)=>{
      if(group.status==='rejected'){skipped.push(requested[i]);return}
      rankings[requested[i]]=group.value.slice(0,8).map(id=>notes[id].hash)
      used.push(requested[i])
      group.value.forEach((id,k)=>rank.set(id,(rank.get(id)??0)+1/(60+k)))
    })
    const ids=[...rank.keys()].sort((a,b)=>rank.get(b)!-rank.get(a)!).slice(0,3)
    if(!ids.length)return fallback(used.length?engine+' 未命中':engine+' 暂不可用')
    const selected=ids.map(i=>notes[i])
    const text=selected.map(n=>excerpt(n,words,Math.floor(1800/selected.length))).join('\n\n')
    const reason=skipped.length?'未使用 '+skipped.join(' + '):''
    return {selected,rankings,used,skipped,reason,result:'对方电脑 · '+engine+' · '+used.join(' + ')+(reason?' · '+reason:'')+'\n'+redact(text)}
  }catch{return fallback(engine+' 暂不可用')}
}
