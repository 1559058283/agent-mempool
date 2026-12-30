import {setImmediate as yieldIO} from 'node:timers/promises'
import {scheduleXerj} from './xerj-sync.js'
import os from 'node:os'
import {ignoredSessions,sessionKey} from './session-selection.js'
import fs from 'node:fs'
import path from 'node:path'
import {parseDocument} from 'yaml'
import {openCodePreviews,sessionContent,sessionSources} from './session-sources.js'
import {panelResolver,previewStamp} from './panel-cache.js'
import type {SessionSource} from './session-sources.js'
import {archivePaths,archiveVersion} from './session-archive.js'
import {discoverAgents} from './discover-agents.js'
import {importHistory,indexedTitles,savedMemories} from './import-library.js'
import {pendingInjection} from './inject.js'
import {control} from './control.js'
import {localSettings,home,local,locked,readProgress,localRedactor,redactLocal,replace,workingRepo,type Repo} from './store.js'
import {knowledgePaths} from './recall.js'

function files(dir:string) {
  return fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).filter(e=>!e.name.startsWith('.')):[]
}
type PanelSession={
  client:string,title:string,ignored:boolean,session_id:string|null,can_pack:boolean,
  repo:string|null,cwd:string|null,root:string|null,file:string,size_mb:number,mtime:string,
  state?:string,preview?:string,archived?:boolean,archive_path?:string
}
function readPreview(source:SessionSource,meta=sessionContent(source,true)) {
  if(!meta) return
  const index=meta.turns.findIndex(turn=>turn.role==='user')
  const first=meta.turns[index]
  return {id:meta.id,cwd:meta.cwd,hasTurns:meta.turns.length>0,
    assistant:meta.turns.some(turn=>turn.role==='assistant'),
    length:first?.text.trim().length??0,
    text:first?redactLocal(first.text).replace(/\s+/g,' ').slice(0,200):undefined}
}

// Keep only sanitized display metadata, never the source turns or authorization state.
export function panelPreviews(read=readPreview) {
  const cache=new Map<string,{stamp:string,value:ReturnType<typeof readPreview>}>()
  function remember(source:SessionSource,stamp:string,value:ReturnType<typeof readPreview>) {
    if(stamp!==previewStamp(source))return
    if(cache.size>=2048&&!cache.has(source.file)) cache.delete(cache.keys().next().value!)
    cache.set(source.file,{stamp,value})
  }
  function preview(source:SessionSource) {
    const stamp=previewStamp(source)
    if(!stamp) {cache.delete(source.file);return}
    const entry=cache.get(source.file)
    if(entry?.stamp===stamp) return entry.value
    const value=read(source)
    // Only native JSONL readers distinguish an internal session from an I/O failure.
    if(value||(!source.generic&&source.file.endsWith('.jsonl'))) remember(source,stamp,value)
    return value
  }
  preview.preload=(sources:SessionSource[])=>{
    if(read!==readPreview) return
    const missing:{source:SessionSource,stamp:string}[]=[]
    for(const source of sources) {
      if(source.client!=='opencode'||source.generic||source.exported) continue
      try {
        const stamp=previewStamp(source)
        if(stamp && cache.get(source.file)?.stamp!==stamp) missing.push({source,stamp})
      } catch { /* Access is checked again by the individual reader. */ }
    }
    for(let i=0;i+1<missing.length;i+=24) {
      const batch=missing.slice(i,i+24)
      try {
        const data=openCodePreviews(batch.map(row=>row.source))
        batch.forEach(({source,stamp},j)=>remember(source,stamp,readPreview(source,data[j])))
      } catch { /* An old schema, lock or oversized batch falls back to single reads. */ }
    }
  }
  return preview
}

type PanelRead=typeof readPreview & {preload?:(sources:SessionSource[])=>void}
// The resolver reuses a Repo only while its local Git config is unchanged.
const panelPaths=new WeakMap<Repo,ReturnType<typeof knowledgePaths>>()

export async function panelData(filter?:string,all=false,showIgnored=false,library=false,resolveRepo=library?panelResolver():workingRepo,preview:PanelRead=library?panelPreviews():readPreview,
  readMeter?:(sources:SessionSource[])=>ReturnType<typeof import('./usage.js').usage>) {
  // Yield between complete read units, never while a repository has changed process.cwd().
  let deadline=performance.now()+16
  function yieldIfBusy() {
    if(performance.now()>=deadline) {
      deadline=performance.now()+16
      return yieldIO()
    }
  }
  const settings=localSettings()
  const whitelist=settings.repo_whitelist
  if(whitelist!==undefined && (!Array.isArray(whitelist)||whitelist.some(x=>typeof x!=='string'))) throw Error('repo_whitelist 须为字符串列表')
  const ignored=ignoredSessions()
  const clean=localRedactor()
  const titles=indexedTitles()
  const byCwd=new Map<string,Repo|undefined>()
  const found=new Map<string,Repo>()
  const selected=filter===undefined?undefined:workingRepo(path.resolve(filter))
  if(filter!==undefined && !selected) throw Error('--repo 须指向本地 Git 仓库')
  if(selected) found.set(selected.root,selected)
  if(readMeter) await yieldIO()
  const candidates=sessionSources(all)
  if(readMeter) await yieldIO()
  if(library&&showIgnored) preview.preload?.(candidates)
  const sessions:PanelSession[]=[]
  const agents=(['codex','claude','antigravity','opencode','vanish'] as const).map(client=>({client,state:'idle',active:0,discovered:0}))
  const newCounts=new Map<string,number>()
  const observed=new Map<string,number>()
  const now=Date.now()
  for(const candidate of candidates) {
    if(readMeter) await yieldIfBusy()
    const {client,file,mtime,size}=candidate
    let hidden:boolean
    try {hidden=ignored.size>0 && ignored.has(sessionKey(file))} catch {continue}
    if(hidden && !showIgnored) continue
    let meta
    try {meta=preview(candidate)} catch {continue}
    if(!meta) continue
    if(!meta.hasTurns && (library || !candidate.title)) continue
    const cwd=typeof meta.cwd==='string' && path.isAbsolute(meta.cwd) ? meta.cwd : null
    if(!all && !cwd) continue
    if(cwd && !byCwd.has(cwd)) byCwd.set(cwd,resolveRepo(cwd))
    const r=cwd?byCwd.get(cwd):undefined
    if(selected && r?.root!==selected.root) continue
    const archived=all && archiveVersion(candidate,r)
    if(!hidden && !archived && meta.hasTurns) newCounts.set(client,(newCounts.get(client) ?? 0)+1)
    if(!library && all && (observed.get(client) ?? 0)>=30) continue
    if(!library && !candidate.generic && !hidden && whitelist?.length && (!r || !whitelist.includes(r.name) && !whitelist.includes(r.root) ||
        !meta.assistant && meta.length<24)) continue
    if(r && !hidden) found.set(r.root,r)
    const group=library?client+':'+(hidden?'ignored':archived?'saved':'new'):client
    if(library && (observed.get(group) ?? 0)>=100) continue
    const age=now-mtime
    const state=age<300000?'active':age<7200000?'recent':'idle'
    const agent=agents.find(a=>a.client===client)
    if(agent) {
      agent.discovered++
      if(state==='active' && !hidden) agent.active++
      if(!hidden && (agent.state==='idle'||state==='active')) agent.state=state
    }
    observed.set(group,(observed.get(group) ?? 0)+1)
    const indexed=meta.id?titles.get(meta.id):undefined
    const row={client,title:clean(indexed || candidate.title || meta.text || path.basename(file)).replace(/\s+/g,' ').slice(0,100),
      ignored:hidden,session_id:meta.id ?? null,
      can_pack:!hidden && Boolean(r && cwd && meta.text!==undefined && meta.assistant && ['codex','claude'].includes(client)),
      repo:r?.name ?? null,cwd,root:r?.root ?? null,file,size_mb:Math.round(size/1048576*100)/100,mtime:new Date(mtime).toISOString()}
    sessions.push(all?{...row,state,preview:meta.text ?? '',archived,...(library&&archived?{archive_path:path.relative(home,archivePaths(candidate,r).output)}:{})}:row)
    if(!all && sessions.length===30) break
  }
  let destinations:Repo[]=[]
  if(library) {
    const workspace=process.env.MEMPOOL_WORKSPACE || path.join(os.homedir(),'Projects')
    const configured=settings.repo_whitelist as string[]|undefined
    const preferred=configured ?? []
    const localRepos:Repo[]=[]
    const dirs=preferred.length?preferred.map(item=>path.resolve(workspace,item)):
      files(workspace).filter(entry=>entry.isDirectory()).map(entry=>path.join(workspace,entry.name))
    for(const dir of dirs) {
      if(readMeter) await yieldIfBusy()
      const r=resolveRepo(dir)
      if(r && r.root===dir) localRepos.push(r)
    }
    const matched=[...found.values()].filter(r=>!preferred.length||preferred.includes(r.name)||preferred.includes(r.root))
    const seen=new Set<string>()
    destinations=(localRepos.length||matched.length?[...localRepos,...matched]:[...found.values()])
      .filter(r=>{
        if(seen.has(r.id)) return false
        seen.add(r.id)
        return true
      })
    for(const r of destinations) found.set(r.root,r)
  }
  const readRepo=(r:Repo)=>{
    const prev=process.cwd()
    process.chdir(r.root)
    try {
      const topics=[r.id,r.fullId].flatMap(id=>{
        const parts=['active',r.name,id]
        return files(local(...parts)).filter(e=>e.isDirectory()&&e.name.startsWith('topics-')).flatMap(e=>{
          const file=local(...parts,e.name,'topics.md')
          if(!fs.existsSync(file)) return []
          return [{path:path.relative(home,file),summary:clean(readProgress(file).body).slice(0,2000),time:fs.statSync(file).mtimeMs}]
        })
      }).sort((a,b)=>b.time-a.time).map(({path,summary})=>({path,summary}))
      const paths=panelPaths.get(r)??knowledgePaths(r)
      panelPaths.set(r,paths)
      const cards=paths.flatMap(parts=>{
        const dir=[...parts,'changes']
        return files(local(...dir)).filter(e=>e.isFile()&&e.name.endsWith('.md')).flatMap(e=>{
          try {
            const file=local(...dir,e.name)
            const {meta}=readProgress(file)
            if(!['active','deprecated','superseded'].includes(meta.status)) return []
            return [{path:path.relative(home,file),title:clean(String(meta.title || e.name)),status:meta.status as string}]
          } catch {return []}
        })
      })
      return {path:r.root,name:r.name,topics,cards}
    } finally {process.chdir(prev)}
  }
  const repos=[]
  for(const r of found.values()) {
    if(readMeter) await yieldIfBusy()
    repos.push(readRepo(r))
  }
  const bookmarks=all?(await import('./bookmarks.js')).bookmarks():[]
  const apps=all?(await discoverAgents(candidates.map(candidate=>candidate.client),destinations.map(r=>r.root))).map(app=>{
      const rows=sessions.filter(session=>session.client===app.client)
      const count=newCounts.get(app.client) ?? 0
      return {...app,count,section:app.kind==='heuristic'?'candidate':count?'available':'other',
        active:rows.filter(row=>!row.ignored&&row.state==='active').length}
    }):[]
  const libraryData=library?{
    dreams:(await import('./dream.js')).pendingDreams(),
    history:importHistory(),
    saved:savedMemories(),
    destinations:destinations.map(r=>({path:r.root,name:r.name})),
    pending:[...new Map([...found.values()].map(r=>[r.id,r])).values()].flatMap(r=>{
      try {
        const pending=pendingInjection(r)
        return pending.map(item=>({path:r.root,project:r.name,...item}))
      } catch {return []}
    })
  }:{}
  const meter=all?(readMeter?await readMeter(candidates):await (await import('./usage.js')).usage(undefined,Date.now(),candidates)):{}
  return {...libraryData,control:control(settings),sessions:all?sessions:sessions.slice(0,30),repos,...(all?{agents,apps,bookmarks,...meter}:{})}
}

export function cardFile(relative:string|undefined) {
  const parts=relative?.split('/') ?? []
  if(![4,5].includes(parts.length) || parts[0]!=='projects'||parts.at(-2)!=='changes'||!parts.at(-1)?.endsWith('.md')||
    parts.some(part=>!part || part.startsWith('.'))) throw Error('无效的温池卡片路径或状态')
  const file=local(...parts)
  if(!fs.lstatSync(file).isFile()) throw Error('卡片须为普通文件')
  return file
}

export async function cardStatus(relative:string|undefined,status:string|undefined) {
  if(!['active','deprecated'].includes(status ?? '')) throw Error('无效卡片状态')
  const file=cardFile(relative)
  return locked(file,()=>{
    const {front,body}=readProgress(file)
    if(!front) throw Error('卡片缺少 YAML 元数据')
    const doc=parseDocument(front.split(/\r?\n/).slice(1,-2).join('\n'))
    if(doc.errors.length || !['active','deprecated','superseded'].includes(String(doc.get('status')))) throw Error('无效卡片状态')
    doc.set('status',status)
    replace(file,'---\n'+String(doc)+'---\n'+body)
    scheduleXerj('projects')
    return JSON.stringify({path:relative,status})
  })
}

export async function panelJSON(data:Awaited<ReturnType<typeof panelData>>) {
    let xerj_online=false
    if(process.env.MEMPOOL_XERJ_SYNC==='1') try {
      const probe=await fetch('http://127.0.0.1:9200/_facts',{signal:AbortSignal.timeout(500),redirect:'error'})
      xerj_online=probe.ok
      await probe.body?.cancel()
    } catch { /* optional local service */ }
    return JSON.stringify({...data,xerj_online})
}
