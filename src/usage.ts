import {codexMeterLines} from './usage-stream.js'
import {observe,harnessTurns,idleAntigravity,type TurnState} from './turn-meter.js'
import fs from 'node:fs'
import path from 'node:path'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'
import {local,replace,redact} from './store.js'
import {indexedTitles} from './import-library.js'
import {codexHome,claudeHome,type SessionSource} from './session-sources.js'
import {entries,readSafe,safePath,userHome} from './agent-registry.js'
function alive(pid:number){try{process.kill(pid,0);return true}catch{return false}}

const zero=()=>({input:0,output:0,read:0,write:0,usd:0,unknown:0})
type Counts=ReturnType<typeof zero>
type Quota={observed_at:number,windows:{minutes:number,remaining:number,resets_at:number}[]}
type Entry=TurnState & {internal?:boolean,quota?:Quota,size:number,mtime:number,ino:number,offset:number,active:boolean,anchor?:string,ctime?:number,closedLine?:boolean,session?:string,model:string,counts:Counts,
  seen:Record<string,Counts>,previous?:number[],resumeIdentity?:string}
const positive=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>0?v:0
// Standard text rates, USD per million tokens: uncached input, cached input, output.
const rates:[RegExp,number,number,number][]=[
  [/opus-4(?:$|-20\d{6}|-[01](?:-|$))|claude-3-opus/,15,1.5,75],
  [/opus/,5,.5,25], [/sonnet-5/,2,.2,10], [/sonnet/,3,.3,15], [/3-5-haiku/, .8,.08,4], [/haiku/,1,.1,5],
  [/gpt-6\.2-astra/,8,.4,40], [/gpt-6.*astra/,10,1,50], [/gpt-6.*terra/,1,.05,5], [/gpt-6.*luna/,.1,.01,.5], [/gpt-6/,2,.1,10],
  [/gpt-5\.6-sol/,5,.5,30], [/gpt-5\.6-terra/,2,.2,12], [/gpt-5\.6-luna/,.2,.02,1.2],
  [/gpt-5\.4-nano/,.2,.02,1.25], [/gpt-5\.4-mini/,.75,.075,4.5], [/gpt-5.*mini/,.25,.025,2], [/gpt-5.*nano/,.05,.005,.4],
  [/gpt-5\.[45]-pro/,30,30,180], [/gpt-5\.5/,5,.5,30], [/gpt-5\.4/,2.5,.25,15],
  [/gpt-5\.[23]|codex/,1.75,.175,14], [/gpt-5/,1.25,.125,10], [/o3-pro/,20,20,80],
  [/o3-mini|o4/,1.1,.275,4.4], [/o3/,2,.5,8],
  [/deepseek.*pro/,1.32,.044,3.96], [/deepseek/,.3,.006,1.2],
  [/gemini.*flash-lite/,.1,.01,.4], [/gemini.*flash/,.3,.03,2.5], [/gemini/,1.25,.125,10]
]
function price(model:string,c:Counts,longWrite:number,client:'claude'|'codex') {
  if(!c.input&&!c.output&&!c.read&&!c.write) return
  const id=typeof model==='string'?model.toLowerCase():''
  const match=rates.find(([pattern])=>pattern.test(id))
  // Private aliases and missing model names use the host's reference rate.
  const [,input,read,output]=match ?? (client==='claude' ? [/./,3,.3,15] as const : [/./,1.75,.175,14] as const)
  c.unknown=match?0:1
  const creation=c.write*1.25+Math.min(longWrite,c.write)*.75
  c.usd=((c.input+creation)*input+c.read*read+c.output*output)/1e6
}
// Pacer statusline envelope contains quota measurements; project logs contain token counts.
function claudeQuota(now:number):Quota|null {
  const raw=readSafe(path.join(claudeHome(),'pacer','claude-statusline.json'),16*1024)
  if(!raw) return null
  try {
    const {captured_at,payload}=JSON.parse(raw)
    if(!Number.isFinite(captured_at)||captured_at<=0||captured_at*1000>now) return null
    const windows:Quota['windows']=[]
    for(const [key,minutes] of [['five_hour',300],['seven_day',10080]] as const) {
      const w=payload?.rate_limits?.[key]
      if(!Number.isFinite(w?.used_percentage)||w.used_percentage<0||w.used_percentage>100) continue
      const reset=typeof w.resets_at==='string'?Date.parse(w.resets_at)/1000:w.resets_at
      if(Number.isFinite(reset)&&reset*1000>now) {
        windows.push({minutes,remaining:100-w.used_percentage,resets_at:reset})
      }
    }
    return windows.length?{observed_at:captured_at*1000,windows}:null
  } catch {return null}
}
function add(to:Counts,part:Counts,sign=1) {
  for(const k of Object.keys(part) as (keyof Counts)[]) to[k]+=sign*part[k]
}
function event(entry:Entry,line:string,client:string,start:number,now:number) {
  if(client==='antigravity'){
    if(!/"(?:USER_INPUT|PLANNER_RESPONSE|ERROR_MESSAGE|GENERIC|TOOL_CALL)"/.test(line)) return
    try {const r=JSON.parse(line); observe(entry,client,r,Date.parse(r.created_at))} catch {}
    return
  }
  const ts=/"timestamp"\s*:\s*"([^"]+)"/.exec(line)?.[1]
  const stamp=ts?Date.parse(ts):NaN
  if(stamp>now)delete entry.resumeIdentity
  const today=stamp>=start&&stamp<=now
  if(today) entry.active=true
  if(!line.includes('report_progress') && !/"(?:usage|turn_context|token_count|token_usage_record|session_meta|task_started|task_complete|turn_aborted|user|assistant)"/.test(line)) return
  let row
  try {row=JSON.parse(line)} catch {return}
  if(row.type==='session_meta') {entry.internal=Boolean(row.payload?.source?.subagent);return}
  if(!entry.internal && stamp<=now) observe(entry,client,row,stamp)
  const p=row.payload??row
  if(row.type==='turn_context') {entry.model=String(p.model??'').slice(0,80);return}
  const c=zero()
  if(client==='claude') {
    const m=row.message,u=m?.usage
    if(!today||row.type!=='assistant'||!u) return
    c.input=positive(u.input_tokens);c.output=positive(u.output_tokens)
    c.read=positive(u.cache_read_input_tokens);c.write=positive(u.cache_creation_input_tokens)
    price(m.model??'',c,positive(u.cache_creation?.ephemeral_1h_input_tokens),'claude')
    const id=createHash('sha256').update(String(m.id??row.uuid??line)).digest('hex').slice(0,24)
    if(entry.seen[id]) add(entry.counts,entry.seen[id],-1)
    entry.seen[id]=c
    if(typeof row.sessionId==="string") entry.session=createHash("sha256").update(row.sessionId).digest("hex")
  } else {
    if(!['token_count','usage'].includes(p.type)) return
    const limits=p.rate_limits
    if(row.type==='event_msg' && p.type==='token_count' && limits && (!limits.limit_id||limits.limit_id==='codex') &&
      Number.isFinite(stamp) && stamp<=now && stamp>=(entry.quota?.observed_at??0)) {
      const windows:Quota['windows']=[]
      for(const w of [limits.primary,limits.secondary]) {
        if(!w || !Number.isInteger(w.window_minutes) || w.window_minutes<=0 || !Number.isFinite(w.used_percent) ||
          w.used_percent<0 || w.used_percent>100 || !Number.isSafeInteger(w.resets_at) || w.resets_at<=0) continue
        windows.push({minutes:w.window_minutes,remaining:100-w.used_percent,resets_at:w.resets_at})
      }
      if(windows.length) entry.quota={observed_at:stamp,windows}
    }
    const total=p.info?.total_token_usage,last=p.info?.last_token_usage??p.usage
    const values=(u:any)=>[positive(u.input_tokens),positive(u.cached_input_tokens),positive(u.output_tokens)]
    if(!total&&!last) return
    let delta=last?values(last):[0,0,0]
    if(total) {
      const next=values(total),prev=entry.previous
      delta=prev&&next.every((n,i)=>n>=prev[i])?next.map((n,i)=>n-prev[i]):last?values(last):next
      entry.previous=next
    }
    if(!today||!delta.some(Boolean)) return
    c.input=Math.max(0,delta[0]-delta[1]);c.read=delta[1];c.output=delta[2]
    price(entry.model,c,0,'codex')
  }
  add(entry.counts,c)
}
async function scan(file:string,client:string,st:fs.Stats,prev:Entry|undefined,start:number,now:number):Promise<Entry> {
  const resumeIdentity=client==='codex'?`${st.dev}:${st.birthtimeMs}`:undefined
  let entry:Entry={resumeIdentity,mtime:st.mtimeMs,ctime:st.ctimeMs,size:st.size,ino:st.ino,offset:0,model:'',active:false,seen:{},counts:zero()}
  if(!st.size) return entry
  const handle=await fs.promises.open(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW)
  try {
    const opened=await handle.stat()
    if(!opened.isFile()||opened.nlink!==1||opened.ino!==st.ino||opened.dev!==st.dev||opened.size<st.size) throw Error('日志已变更')
    // shortcut: validate the ends of append-only logs, use full hashes for mutable sources.
    async function anchor(size:number) {
      const n=Math.min(1024,size),buf=Buffer.alloc(n)
      const hash=createHash('sha256')
      for(const offset of size>n?[0,size-n]:[0]) {
        if((await handle.read(buf,0,n,offset)).bytesRead!==n) throw Error('日志已变更')
        hash.update(buf)
      }
      return {anchor:hash.digest('hex'),closedLine:buf[n-1]===10||buf[n-1]===13}
    }
    if(prev?.closedLine&&(!prev.resumeIdentity||prev.resumeIdentity===resumeIdentity)&&prev.ino===st.ino&&prev.offset===prev.size&&prev.size>0&&prev.size<st.size&&
        prev.anchor&&prev.anchor===(await anchor(prev.size)).anchor) entry=structuredClone(prev)
    const tail=await anchor(st.size)
    const stream=handle.createReadStream({start:entry.offset,end:st.size-1,autoClose:false,highWaterMark:512*1024})
    if(client==='codex') await codexMeterLines(stream,line=>event(entry,line,client,start,now))
    else for await(const line of createInterface({input:stream,crlfDelay:Infinity})) event(entry,line,client,start,now)
    stream.destroy()
    return Object.assign(entry,tail,{offset:st.size,size:st.size,mtime:st.mtimeMs,ctime:st.ctimeMs})
  } finally {await handle.close()}
}
type UsageCache={day:number,files:Record<string,Entry>,continuations?:Record<string,Entry>}
let cacheMemo:{file:string,mtimeMs:number,ctimeMs:number,size:number,ino:number,data:UsageCache}|null=null
function readUsageCache(file:string,start:number):UsageCache {
  const st=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!st?.isFile()) {cacheMemo=null;return {day:start,files:{}}}
  if(cacheMemo && cacheMemo.file===file && cacheMemo.mtimeMs===st.mtimeMs && cacheMemo.ctimeMs===st.ctimeMs && cacheMemo.size===st.size && cacheMemo.ino===st.ino && cacheMemo.data.day===start) {
    return cacheMemo.data
  }
  try {
    const saved=JSON.parse(fs.readFileSync(file,'utf8'))
    if(saved.version===6 && saved.files) {
      const data:UsageCache={day:start,files:saved.day===start?saved.files:{}}
      if(cacheMemo?.file===file && cacheMemo.data.day===start)data.continuations=cacheMemo.data.continuations
      const yesterday=new Date(start)
      yesterday.setDate(yesterday.getDate()-1)
      if(saved.day===yesterday.getTime()){
        // Keep only append checkpoints in memory. A resumed thread still goes through scan's anchor checks.
        data.continuations={}
        for(const [id,e] of Object.entries<Entry>(saved.files)){
          if(e.resumeIdentity && e.closedLine && e.mtime<start)
            data.continuations[id]={...e,counts:zero(),active:false,seen:{}}
        }
      }
      cacheMemo={file,mtimeMs:st.mtimeMs,ctimeMs:st.ctimeMs,size:st.size,ino:st.ino,data}
      return data
    }
  } catch {}
  cacheMemo=null
  return {day:start,files:{}}
}
function meterRoots():Record<string,string> {
  const ag=process.env.ANTIGRAVITY_HOME??path.join(userHome(),'.gemini','antigravity')
  return {codex:path.join(codexHome(),'sessions'),claude:path.join(claudeHome(),'projects'),antigravity:path.join(ag,'brain')}
}

// Hints only. Never open a name supplied by fs.watch. The normal inventory TTL remains the fallback.
export function watchMeter(signal:AbortSignal,notify:()=>void) {
  if(process.platform!=='darwin'&&process.platform!=='win32')return
  const changed=new Set<string>()
  for(const root of Object.values(meterRoots())){
    if(!safePath(root))continue
    try {
      fs.watch(root,{recursive:true,persistent:false,signal},(kind,name)=>{
        if(name&&!name.endsWith('.jsonl')&&kind!=='rename')return
        // Bound bursts such as an import and request one normal rescan.
        changed.add(name&&changed.size<64?path.join(root,name):'')
        notify()
      }).on('error',()=>changed.add(''))
    }catch { /* This volume does not deliver events. */ }
  }
  return changed
}

export async function usage(candidates?:Pick<SessionSource,'client'|'file'|'mtime'>[],now=Date.now(),otherClients:Pick<SessionSource,'client'|'file'|'mtime'>[] = [],changedFiles?:Set<string>) {
  const day=new Date(now);day.setHours(0,0,0,0)
  const start=day.getTime(),file=local('usage-cache.json')
  const cache=readUsageCache(file,start)
  const roots=meterRoots(),agBrain=roots.antigravity,agDir=path.dirname(agBrain)
  type Row=Pick<SessionSource,'client'|'file'|'mtime'>
  const inventory=local('usage-files.json')
  let recent:Row[]=[],fresh=false
  try {
    const memo=JSON.parse(fs.readFileSync(inventory,'utf8'))
    if(memo.start===start && Array.isArray(memo.rows) && now>=memo.at && now-memo.at<(memo.rows.length?30000:6000)) {
      recent=memo.rows
      fresh=true
    }
  } catch {}
  if(changedFiles?.size){
    const known=new Set(recent.map(r=>r.file))
    if([...changedFiles].some(file=>!known.has(file)))fresh=false
    changedFiles.clear()
  }
  // Codex files stay under the creation date when an old thread resumes.
  function walk(client:string,dir:string):Row[] {
    return entries(dir).flatMap(e=>{
      const file=path.join(dir,e.name)
      if(e.isDirectory()&&!e.name.startsWith('.')) return walk(client,file)
      if(!e.isFile()||!e.name.endsWith('.jsonl')) return []
      const mtime=fs.lstatSync(file,{throwIfNoEntry:false})?.mtimeMs
      return mtime!==undefined&&mtime>=start?[{client,file,mtime}]:[]
    })
  }
  let rows:Row[]
  if(candidates) rows=candidates.filter(r=>r.mtime>=Math.min(start,now-120000))
  else if(fresh && !otherClients.length) {
    rows=recent.flatMap(r=>{
      if(!roots[r.client]) return [{...r,file:''}]
      if(!r.file.startsWith(roots[r.client]+path.sep)||!safePath(r.file)||!r.file.endsWith('.jsonl')) return []
      const st=fs.statSync(r.file,{throwIfNoEntry:false})
      return st?[{...r,mtime:st.mtimeMs}]:[]
    })
  } else {
    rows=[...walk('codex',roots.codex),...walk('claude',roots.claude)]
    for(const e of entries(agBrain).filter(e=>e.isDirectory())){
      const file=path.join(agBrain,e.name,'.system_generated','logs','transcript.jsonl')
      const st=fs.lstatSync(file,{throwIfNoEntry:false})
      if(st?.isFile()&&now-st.mtimeMs<300000&&safePath(file)) rows.push({client:'antigravity',file,mtime:st.mtimeMs})
    }
  }
  if(otherClients.length) rows.push(...otherClients.filter(r=>!roots[r.client]&&now-r.mtime<120000))
  if(candidates||!fresh||otherClients.length) {
    fs.mkdirSync(path.dirname(inventory),{recursive:true,mode:0o700})
    replace(inventory,JSON.stringify({start,at:now,rows:rows.map(({client,file,mtime})=>({client,file:roots[client]?file:'',mtime}))}))
  }
  const sessionIds:Record<string,Set<string>>={claude:new Set(),codex:new Set()}
  const claudeMessages=new Map<string,Counts>()
  const active=new Set<string>()
  const today_usage=Object.fromEntries(['codex','claude'].map(client=>[client,{...zero(),sessions:0,total_tokens:0,cache_hit_rate:0,estimated_usd:null as number|null}]))
  let latestQuota:Quota|undefined
  const turns:{client:string,state:TurnState,file?:string,model?:string}[]=[]
  let idle:Set<string>|undefined
  let changed=false
  for(const row of rows) {
    if(now-row.mtime>=0&&now-row.mtime<120000) active.add(row.client)
    if(row.client==='antigravity' ? now-row.mtime>300000 : !today_usage[row.client]||row.mtime<start) continue
    const st=fs.lstatSync(row.file,{throwIfNoEntry:false})
    if(!st?.isFile()||st.nlink!==1) continue
    const id=createHash('sha256').update(row.file).digest('hex'),prev=cache.files[id]
    let entry=prev
    if(!prev||prev.mtime!==st.mtimeMs||prev.size!==st.size||prev.ino!==st.ino||(prev.ctime!==undefined&&prev.ctime!==st.ctimeMs)) {
      const resume=row.client==='codex'?cache.continuations?.[id]:undefined
      entry=await scan(row.file,row.client,st,prev??resume,start,now)
      if(resume)delete cache.continuations![id]
      cache.files[id]=entry;changed=true
    }
    if(entry.quota && (!latestQuota || entry.quota.observed_at>latestQuota.observed_at)) latestQuota=entry.quota
    if(row.client==='antigravity'){
      if(entry.turn && entry.answer){
        idle??=idleAntigravity(agDir)
        if(idle.has(path.relative(agBrain,row.file).split(path.sep)[0])){
          const end={...entry.turn,done:true}
          turns.push({client:row.client,state:{ending:end},file:row.file})
          continue
        }
      }
      turns.push({client:row.client,state:entry,file:row.file})
      continue
    }
    if(!entry.internal && !row.file.split(path.sep).includes('subagents')) turns.push({client:row.client,state:entry,file:row.file,model:entry.model})
    const sum=today_usage[row.client]
    if(row.client==='claude') {
      for(const [message,counts] of Object.entries(entry.seen)) claudeMessages.set(message,counts)
    } else add(sum,entry.counts)
    if(entry.active) sessionIds[row.client].add(entry.session??id)

  }
  for(const c of claudeMessages.values()) add(today_usage.claude,c)
  for(const [client,sum] of Object.entries(today_usage)) {
    sum.sessions=sessionIds[client].size
    const input=sum.input+sum.read+sum.write
    sum.total_tokens=input+sum.output;sum.cache_hit_rate=input?sum.read/input:0
    sum.estimated_usd=sum.usd
  }
  if(changed) {fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});replace(file,JSON.stringify({day:start,files:cache.files,version:6}))}
  const dir=local('activity')
  const dream=fs.existsSync(dir)&&fs.readdirSync(dir).some(n=>/^dream-\d+$/.test(n)&&alive(Number(n.slice(6))))
  const quota=latestQuota&&{...latestQuota,windows:latestQuota.windows.filter(w=>w.resets_at*1000>now)}
  for(const state of harnessTurns(now)) turns.push({client:'deepseek',state})
  let titles:Map<string,string>|undefined
  function recentTurns(field:'turn'|'ending'){
    return turns.flatMap(({client,state,file,model})=>{
      const t=state[field]
      if(!t||now<t.at||now-t.at>(field==='ending'?1800000:300000)||field==='turn'&&t.done) return []
      const thread=file && client==='antigravity'
        ? file.split(path.sep).at(-4)?.match(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i)?.[0]
        : file && ['codex','claude'].includes(client)
        ? path.basename(file).match(/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?=_|\.jsonl$)/i)?.[1]:undefined
      const title=thread && client==='codex'?(titles??=indexedTitles()).get(thread):undefined
      return [{client,at:t.at,start:t.start,output:t.output,thread,model,
        title:title?redact(title).split('\n')[0].slice(0,100):undefined,percent:t.percent}]
    }).sort((a,b)=>b.at-a.at)
  }
  const external=(await import('./external-meter.js')).readings(now)
  for(const row of external) if(row.percent<100) active.add(row.client)
  const tasks=[...recentTurns('turn'),...external.filter(r=>r.percent<100)].sort((a,b)=>b.at-a.at)
  const history=[...recentTurns('ending'),...external.filter(r=>r.percent===100)].sort((a,b)=>b.at-a.at).slice(0,60)
  // Keep the short notification window independent of paginated task history.
  const ends=history.filter(turn=>now-turn.at<=90000)
  return {compact:{tasks,ends,history,running:tasks[0]??null,ending:ends[0]??null},antigravity_quota:null,claude_quota:claudeQuota(now),codex_quota:quota?.windows.length?quota:null,today_usage,active_progress:{clients:[...active],dream,flow:null}}
}
