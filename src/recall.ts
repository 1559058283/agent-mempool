import * as fs from 'node:fs'
import {parse} from 'yaml'
import {createInterface} from 'node:readline/promises'
import {rank} from './search/bm25.js'
import {retrieve} from './search/registry.js'
import {localSettings,git,key,local,readProgress,redact,snapshot,workItem,type Repo} from './store.js'

import {cleanLines,cleanText,codeSymbols,terms,snippet} from './evidence.js'
export function knowledgePaths(r:Repo) {
  let alias=''
  try { alias=git('-C',r.root,'config','--local','--get','mempool.knowledgeAlias') }
  catch(error) { if ((error as {status?:number}).status!==1) throw error }
  const paths=[['projects',r.name,r.id],['projects',r.name,r.fullId]]
  if (alias) paths.unshift(['projects',key(alias)])
  return paths
}
function readCards(parts:string[],global=false) {
  const dir=local(...parts)
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile() && !e.name.startsWith('.') && e.name.endsWith('.md')).flatMap(({name})=>{
    const body=fs.readFileSync(local(...parts,name),'utf8')
    const match=/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(body)
    if (!match && !global) return []
    // Never index broken frontmatter as an active document or expose YAML diagnostics.
    let meta
    try { meta=match ? parse(match[1]) ?? {} : {} } catch { return [] }
    if(!match && /^---\r?\n/.test(body)) return []
    if (meta.superseded_by) return []
    if (meta.status!=='active' && !(global && meta.status===undefined)) return []
    const content=match?.[2] ?? body
    const title=cleanText(String(meta.title || content.split('\n').find(s=>s.startsWith('# '))?.slice(2) || name)) || redact(name)
    const fields=[title,meta.tags,meta.modules,meta.files].flat().join(' ')
    const lines=cleanLines(content)
    const titleLine=match?match[0].slice(0,match[0].length-content.length).split('\n').findIndex(s=>/^title:/.test(s))+1:0
    return [{titleLine,name,title,path:[...parts,name].join('/'),meta,body:content,lines,offset:match?body.slice(0,body.length-content.length).split('\n').length-1:0,words:terms(fields+' '+fields+' '+lines.join(' '))}]
  })
}
export function cards(r:Repo) {
  const list=knowledgePaths(r).flatMap(parts=>readCards([...parts,'changes']))
  return [...new Map(list.reverse().map(card=>[card.name,card])).values()]
}
function documents(r:Repo,cold:boolean) {
  const warm=[...cards(r),...readCards(['projects','_global'],true)]
  if(!cold) return warm
  const archive=[r.id,r.fullId].flatMap(id=>{
    const parts=['archive',r.name,id]
    const dir=local(...parts)
    if(!fs.existsSync(dir)) return []
    return fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile() && !e.name.startsWith('.') && e.name.endsWith('.md')).map(e=>{
      const body=fs.readFileSync(local(...parts,e.name),'utf8')
      const lines=cleanLines(body)
      return {titleLine:0,name:e.name,title:e.name,path:[...parts,e.name].join('/'),meta:{memory_type:'cold'},body,lines,offset:0,words:terms(lines.join(' '))}
    })
  })
  return [...warm,...archive]
}
function weight(kind:unknown) {
  return kind==='rule'?1.4:kind==='fact'?1.15:kind==='episode'?.9:kind==='cold'?.75:1
}
function hitSummary(doc:ReturnType<typeof cards>[number],query:string) {
  // Drop question framing only if the remaining phrase appears in this document.
  const core=query.trim().replace(/^(?:请问|帮我查一下|请帮我查一下)/,'').replace(/(?:需要什么|是什么|怎么做|怎么办|在哪里|要怎么做)[？?]?$/,'')
  if(core!==query.trim() && /[\p{Script=Han}]{3,}/u.test(core) &&
    (doc.title.includes(core)||doc.lines.some(s=>s.includes(core))))query=core
  const exact=query.toLowerCase().trim()
  if(doc.titleLine && exact && doc.title.toLowerCase().includes(exact) && !doc.lines.some(s=>s.toLowerCase().includes(exact))) {
    const neighbors=doc.lines.slice(0,Math.max(0,doc.titleLine+2-doc.offset)).map(s=>s.slice(0,100))
    const end=neighbors.length?doc.offset+neighbors.length:doc.titleLine
    const heading='L'+doc.titleLine+'-L'+end+' '+doc.title
    return [heading,...neighbors].join('\n').slice(0,240)
  }
  const direct=snippet(doc.lines,query,doc.offset)
  if(direct||!/[\p{Script=Han}]{3,}/u.test(query)||codeSymbols(query).length) return direct
  // Punctuation or an inserted conjunction can break a phrase despite a strong BM25 hit.
  const pairs=[...new Set(terms(query).filter(s=>/^[\p{Script=Han}]{2}$/u.test(s)))]
  const found=pairs.filter(s=>doc.words.includes(s))
  return found.length>=Math.max(2,Math.ceil(pairs.length/2))?snippet(doc.lines,found.join(' '),doc.offset):''
}
export function relatedCards(warm:ReturnType<typeof cards>,query:string,count=5) {
  return rank(warm,query).map(({doc,score})=>({path:doc.path,title:doc.title,summary:hitSummary(doc,query),score:score*weight(doc.meta.memory_type)}))
    .filter(hit=>hit.summary).sort((a,b)=>b.score-a.score).slice(0,count)
}
export async function choose(r:Repo,query:string) {
  if(!process.stdin.isTTY) return []
  const options=(await findMemories(r,query)).map(hit=>({...hit,name:hit.path.split('/').at(-1)!}))
  if (!options.length) return []
  const rl=createInterface({input:process.stdin,output:process.stderr})
  try {
    options.forEach((c,i)=>console.error(i+1,c.title))
    let answer=''
    try { answer=await rl.question('关联历史卡编号（回车或等待 5 秒选前三项，0 跳过）: ',{signal:AbortSignal.timeout(5000)}) }
    catch(e) {if (!(e instanceof Error && e.name==='AbortError')) throw e}
    if (answer.trim()==='0') return []
    const nums=answer.trim()?answer.trim().split(/[,，\s]+/).map(Number):[1,2,3].slice(0,options.length)
    if (nums.some(n=>!Number.isInteger(n)||n<1||n>options.length)) throw Error('无效的卡片编号')
    return [...new Set(nums)].map(n=>options[n-1].name)
  } finally {rl.close()}
}
const cost=(c:string)=>c.charCodeAt(0)<128?0.25:1.5
const measure=(text:string)=>[...text].reduce((n,c)=>n+cost(c),0)
export function limit(text:string,budget:number) {
  let result='',used=0
  for (const c of redact(text)) {
    used+=cost(c)
    if (used>budget) break
    result+=c
  }
  return result
}
export function memoryIndex(active:ReturnType<typeof cards>) {
  const ordered=active.filter(c=>['rule','fact'].includes(c.meta.memory_type)).sort((a,b)=>
    weight(b.meta.memory_type)-weight(a.meta.memory_type) || Number(b.meta.confidence??0)-Number(a.meta.confidence??0) || a.path.localeCompare(b.path))
  const lines=['# 项目记忆索引']
  const visible=ordered.slice(0,ordered.length>199?198:199)
  for(const c of visible) lines.push((c.meta.memory_type==='rule'?'铁律':'事实')+' · '+c.title.replace(/\s+/g,' ')+' ('+c.path+')')
  if(ordered.length>visible.length) lines.push('…还有 '+(ordered.length-visible.length)+' 条')
  return redact(lines.join('\n'))+'\n'
}
export async function boot(r:Repo,goal:string,progress:string,git:string,pins:string[],query:string,topics='',focus?:string) {
  const max=localSettings().injection?.max_tokens ?? 2500
  if (!Number.isSafeInteger(max)||max<100) throw Error('max_tokens 需为至少 100 的整数')
  const rules=knowledgePaths(r).map(parts=>local(...parts,'RULES.md')).find(file=>fs.existsSync(file))
  const hits=cards(r)
  const names=[...new Set([...(focus?[focus]:[]),...pins,...(query ? (await findMemories(r,query,false,focus?3:2)).map(c=>c.path.split('/').at(-1)!).filter(name=>name!==focus).slice(0,2) : [])])]
  const history=names.map(n=>hits.find(c=>c.name===n)).filter(c=>c!==undefined)
    .map(c=>c.name+'\n'+limit(c.body,240)).join('\n')
  const indexFile=local('projects',r.name,r.id,'MEMORY_INDEX.md')
  const indexText=fs.existsSync(indexFile)?limit(memoryIndex(hits),max*.15):''
  const ruleText=limit(rules?fs.readFileSync(rules,'utf8'):'',max*.15)
  const topicText=limit(topics,max*.15-measure(indexText))
  const historyText=limit(history,max*.30-measure(topicText+indexText))
  const goalText=limit(goal,max*.10)
  const gitText=limit('当前 Git 状态\n'+git,max*.10)
  const hint=limit('用 memory_read(path, start_line, end_line) 回查原文。',max*.10)
  const progressBudget=Math.min(max*.25+(max*.15-measure(ruleText))+(max*.30-measure(historyText)-measure(topicText+indexText)),
    max-measure(indexText+ruleText+topicText+historyText+goalText+gitText+hint)-3.5)
  let progressText=limit(progress,progressBudget)
  const next=/^## 下一步[^\n]*\n[\s\S]*?(?=^## |(?![\s\S]))/m.exec(redact(progress))
  if(next && !progressText.includes(next[0].trim())) {
    const tail=limit(next[0].trim(),Math.max(8,progressBudget*.65))
    progressText=limit(progress.split(/^## 下一步/m)[0],progressBudget-measure(tail)-.5)+'\n\n'+tail
  }
  return [indexText,topicText,ruleText,goalText,progressText,gitText,historyText,hint].filter(Boolean).join('\n\n')
}

export async function searchReport(r:Repo,query:string,cold=false,top=5,engine?:string,strict=false) {
  const docs=documents(r,cold)
  const {used,scores,fallback}=await retrieve(docs,query,top,engine,strict)
  const symbols=codeSymbols(query)
  // An expansion may leave the seed document, but a near-match cannot invent the seed.
  const anchored=symbols.some(s=>docs.some(doc=>doc.words.includes(s)))
  const ranked=docs.flatMap((doc,index)=>{
    const hit=scores.get(index)
    if(!hit) return []
    const matches=symbols.filter(s=>doc.words.includes(s)).length
    if(symbols.length && !matches && !(hit.line && hit.hop && anchored)) return []
    return [{doc,hit,score:hit.score*weight(doc.meta.memory_type)*(1+matches)}]
  }).sort((a,b)=>b.score-a.score)
  const hits=[]
  for(const {doc,hit,score} of ranked) {
    let summary=hitSummary(doc,query)
    if(hit.line && (!summary||hit.hop)) {
      const start=Math.max(0,hit.line-2),end=Math.min(doc.lines.length,hit.line+3)
      const excerpt=doc.lines.slice(start,end).filter(Boolean).join(' ').slice(0,210)
      if(excerpt) summary='L'+(start+doc.offset+1)+'-L'+(end+doc.offset)+' '+excerpt
    }
    if(summary) hits.push({path:doc.path,title:redact(doc.title),score,summary:redact(summary),
      ...(hit.hop!==undefined?{hop:hit.hop}:{})})
    if(hits.length>=top) break
  }
  return {used,fallback,hits}
}

export async function findMemories(r:Repo,query:string,cold=false,top=5,localOnly=false,engine?:string) {
  return (await searchReport(r,query,cold,top,localOnly?'local-bm25':engine)).hits
}

export async function wakeup(r:Repo,{task,file,label}:ReturnType<typeof workItem>,query='') {
  const {meta,body}=readProgress(file)
  const {topicLedger}=await import('./topics.js')
  const topic=readProgress(topicLedger(r,file))
  return boot(r,task?fs.readFileSync(local('tasks',task+'.md'),'utf8'):label,body || '尚无本地交接记录。',snapshot(),Array.isArray(meta.pinned_cards)?meta.pinned_cards:[],query || topic.meta.focus_title || '',topic.body,topic.meta.focus)
}
