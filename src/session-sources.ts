import {cursorMessages,cursorSources} from './cursor-sessions.js'
import {StringDecoder} from 'node:string_decoder'
import {cleanLines} from './evidence.js'
import fs from 'node:fs'
import {entries,readSafe,registry,resolveSource,safePath,userHome} from './agent-registry.js'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {internalCodex,logs} from './extract.js'
import {ignoredSessions,sessionKey} from './session-selection.js'
import {local,redact,workingRepo} from './store.js'

export type SessionClient='codex'|'claude'|'antigravity'|'opencode'|'vanish'
export type SessionSource={client:string,file:string,mtime:number,size:number,cwd?:string,title?:string,exported?:boolean,generic?:boolean,externalMarkdown?:boolean}
export type Turn={role:'user'|'assistant',text:string,timestamp?:string}
const agentHome=(key:string,...fallback:string[])=>process.env[key] || path.join(userHome(),...fallback)
export const codexHome=()=>agentHome('CODEX_HOME','.codex')
export const claudeHome=()=>agentHome('CLAUDE_HOME','.claude')
const agHome=()=>agentHome('ANTIGRAVITY_HOME','.gemini','antigravity')
const ocHome=()=>agentHome('OPENCODE_DATA_HOME','.local','share','opencode')
const dsHome=()=>agentHome('DSH_HOME','.dsh')

function directory(dir:string) {
  return entries(dir)
}
function* compressed(dir:string):Generator<string> {
  for(const entry of directory(dir)) {
    if(entry.name.startsWith('.')) continue
    const file=path.join(dir,entry.name)
    if(entry.isDirectory()) yield* compressed(file)
    if(entry.isFile() && entry.name==='session.v4.jsonl.zstd') yield file
  }
}
function source(client:string,file:string):SessionSource[] {
  if(!safePath(file)) return []
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  return stat?.isFile() && stat.nlink===1?[{client,file,mtime:stat.mtimeMs,size:stat.size}]:[]
}
function sql(db:string,query:string):any[] {
  const result=execFileSync('sqlite3',['-readonly','-json',db,query],{
    encoding:'utf8',timeout:2000,maxBuffer:24*1024*1024,stdio:['ignore','pipe','pipe']
  })
  return result?JSON.parse(result):[]
}
function genericSources(client:string,relative:string,memory:boolean):SessionSource[] {
  const pattern=resolveSource(relative)
  if(pattern.includes('/*/')) {
    const [parent,rest]=relative.split('/*/')
    return entries(resolveSource(parent)).filter(e=>e.isDirectory()).flatMap(e=>genericSources(client,path.join(parent,e.name,rest),memory))
  }
  function visit(file:string,depth:number):SessionSource[] {
    if(!safePath(file)) return []
    const stat=fs.lstatSync(file,{throwIfNoEntry:false})
    if(!stat) return []
    if(stat.isDirectory()) return depth<3?entries(file).filter(e=>!e.name.startsWith('.')).flatMap(e=>visit(path.join(file,e.name),depth+1)):[]
    if(!stat.isFile()||stat.nlink!==1||stat.size===0||(stat.size>32*1024*1024&&!file.endsWith('.jsonl'))||!(memory?/\.md$/i:/\.jsonl?$/i).test(file)) return []
    return [{client,file,size:stat.size,mtime:stat.mtimeMs,generic:true,title:memory?path.basename(file,'.md'):undefined}]
  }
  return visit(pattern,0)
}
export function localTranscripts(includeAntigravity=true,includeAgyCLI=false,only?:string):SessionSource[] {
  const list=[
    ...[...logs(path.join(codexHome(),'sessions'),only)].flatMap(file=>source('codex',file)),
    ...[...logs(path.join(claudeHome(),'projects'),only)].flatMap(file=>source('claude',file))
  ]
  const homes=new Set(includeAntigravity?[agHome()]:[])
  if(includeAgyCLI)homes.add(agentHome('ANTIGRAVITY_CLI_HOME','.gemini','antigravity-cli'))
  for(const home of homes){
    const brain=path.join(home,'brain')
    if(only!==undefined&&!only.startsWith(brain+path.sep)) continue
    for(const entry of directory(brain)) if(entry.isDirectory()&&!entry.name.startsWith('.')) {
      const file=path.join(brain,entry.name,'.system_generated','logs','transcript.jsonl')
      if(only!==undefined&&file!==only)continue
      if(['.system_generated','logs'].some((_,i)=>fs.lstatSync(path.join(brain,entry.name,...['.system_generated','logs'].slice(0,i+1)),{throwIfNoEntry:false})?.isSymbolicLink())) continue
      list.push(...source('antigravity',file))
    }
  }
  return list
}
export function sessionSources(all=false):SessionSource[] {
  const list=localTranscripts(all)
  if(all) {
    list.push(...cursorSources())
    for(const rule of registry()) {
      if(!['codex','claude','antigravity','opencode','vanish'].includes(rule.id))
        for(const dir of rule.sessionSources) list.push(...genericSources(rule.id,dir,false))
      for(const dir of rule.memoryDirs) list.push(...genericSources(rule.id,dir,true))
    }
    for(const app of directory(local('exports'))) {
      if(!app.isDirectory()||!(/^[a-z][a-z0-9-]{0,39}$/).test(app.name)) continue
      const dir=local('exports',app.name)
      for(const entry of directory(dir)) if(entry.isFile()&&/^[\p{L}\p{N}][\p{L}\p{N}. _-]*\.md$/u.test(entry.name)) {
        list.push(...source(app.name,path.join(dir,entry.name)).map(row=>({...row,exported:true,title:path.basename(entry.name,'.md')})))
      }
    }
    list.push(...[...compressed(path.join(dsHome(),'sessions'))].flatMap(file=>source('vanish',file)))
    const db=path.join(ocHome(),'opencode.db')
    if(safePath(db)&&fs.lstatSync(db).isFile()) try {
      for(const row of sql(db,'SELECT id,directory,title,time_updated FROM session WHERE parent_id IS NULL AND time_archived IS NULL ORDER BY time_updated DESC')) {
        if(!/^ses_[\w-]+$/.test(row.id) || !Number.isFinite(row.time_updated)) continue
        list.push({client:'opencode',file:db+'#'+row.id,mtime:row.time_updated,size:0,cwd:row.directory,title:row.title})
      }
    } catch { /* OpenCode unavailable or an older schema */ }
  }
  return [...new Map(list.map(row=>[row.client+' '+row.file,row])).values()].sort((a,b)=>b.mtime-a.mtime)
}

// Stop decoding the preview as soon as its reader has enough turns.
export function* records(text:string|Buffer) {
  let start=0
  while(start<text.length) {
    const end=text.indexOf('\n',start)
    const to=end<0?text.length:end
    if(to>start) {
      const line=typeof text==='string'?text.slice(start,to):text.toString('utf8',start,to)
      try {yield JSON.parse(line)} catch { /* partial or malformed record */ }
    }
    start=to+1
  }
}
function textOf(content:unknown) {
  if(typeof content==='string') return content
  if(!Array.isArray(content)) return ''
  return content.filter(item=>['text','input_text','output_text'].includes(item?.type)&&typeof item.text==='string')
    .map(item=>item.text).join('\n')
}
export function turn(role:unknown,content:unknown,time?:unknown):Turn[] {
  if(role!=='user' && role!=='assistant') return []
  const text=cleanLines(textOf(content),true).join('\n').replace(/^\n+|\n+$/g,'')
  if(!text ||
    /^\{\s*"outcome"\s*:\s*"allow"\s*\}$/.test(text)) return []
  const timestamp=typeof time==='string' && Number.isFinite(Date.parse(time))?new Date(time).toISOString():undefined
  return [{role,text,...(timestamp?{timestamp}:{})}]
}
function* fileRecords(file:string,dialogueOnly=false) {
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW)
  const decoder=new StringDecoder('utf8'),buf=Buffer.alloc(128*1024)
  // Split each chunk once. Compaction records can span hundreds of chunks.
  let parts:string[]=[]
  function parse(line:string){
    if(dialogueOnly && /^\{"timestamp":"[0-9T:.Z+-]+",(?:"ordinal":\d+,)?"type":"(?:event_msg|compacted|turn_context|response_item","payload":\{"type":"(?:reasoning|function_call|function_call_output|custom_tool_call|custom_tool_call_output))"/.test(line))return
    try{return JSON.parse(line)}catch{return}
  }
  try {
    let left=fs.fstatSync(fd).size
    while(left>0) {
      const n=fs.readSync(fd,buf,0,Math.min(buf.length,left),null)
      if(!n) break
      left-=n
      const chunk=decoder.write(buf.subarray(0,n))
      let start=0,end
      while((end=chunk.indexOf('\n',start))!==-1){
        const piece=chunk.slice(start,end)
        const record=parse(parts.length ? parts.join('')+piece : piece)
        parts=[]
        if(record!==undefined)yield record
        start=end+1
      }
      if(start<chunk.length)parts.push(chunk.slice(start))
    }
    const final=parse(parts.join('')+decoder.end())
    if(final!==undefined)yield final
  } finally {fs.closeSync(fd)}
}

export function markdownTurns(raw:string):Turn[] {
  const marked=raw.startsWith('<!-- agent-mempool session v1 -->')
  const turns:Turn[]=[]
  let role:string|undefined,lines:string[]=[],fence=''
  for(const line of raw.split(/\r?\n/)) {
    const header=!fence && (marked?/^## (User|Assistant)$/:/^(?:#{1,3} |\*\*)(User|Assistant|Cursor|用户|助手)(?:[:：]?\*\*|[:：])?\s*$/i).exec(line)
    if(header) {
      turns.push(...turn(role,lines.join('\n')))
      role=/^(?:user|用户)$/i.test(header[1])?'user':'assistant'
      lines=[]
    } else if(role) {
      if(!marked) {
        const delimiter=/^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
        if(delimiter && (!fence || delimiter.startsWith(fence))) fence=fence?'':delimiter
      }
      lines.push(marked?line.replace(/^> ?/,''):line)
    }
  }
  return [...turns,...turn(role,lines.join('\n'))]
}
function openCodeText(id:string,preview:boolean) {
  if(!/^ses_[\w-]+$/.test(id)) throw Error('无效的 OpenCode session ID')
  return `SELECT m.id,json_extract(m.data,'$.role') AS role, json_extract(p.data,'$.text') AS text
      FROM message m JOIN part p ON p.message_id=m.id WHERE m.session_id='${id}' AND json_extract(p.data,'$.type')='text'
      ORDER BY m.time_created,m.id,p.time_created,p.id${preview?' LIMIT 12':''}`
}
function openCodeTurns(rows:{id:string,role:string,text:string}[]) {
  const turns:Turn[]=[]
  let messageId:string|undefined,role:string|undefined,parts:string[]=[]
  for(const row of rows) {
    if(row.id!==messageId) {
      if(parts.length) turns.push(...turn(role,parts.join('\n')))
      messageId=row.id;role=row.role;parts=[]
    }
    parts.push(row.text)
  }
  if(parts.length) turns.push(...turn(role,parts.join('\n')))
  return turns
}

// Keep the per-session limit and ordering, but read all members of a batch in one snapshot.
export function openCodePreviews(sources:SessionSource[]) {
  const db=path.join(ocHome(),'opencode.db')
  const stat=fs.lstatSync(db,{throwIfNoEntry:false})
  if(!stat?.isFile()||stat.nlink!==1||!safePath(db)||!sources.length||sources.length>24) throw Error('无效的 OpenCode 批次')
  const ids=sources.map(s=>{
    if(s.client!=='opencode'||!s.file.startsWith(db+'#')) throw Error('无效的 OpenCode 数据源')
    return s.file.slice(db.length+1)
  })
  const rows=sql(db,ids.map((id,i)=>`SELECT ${i} AS batch,* FROM (${openCodeText(id,true)})`).join(' UNION ALL '))
  return sources.map(({cwd},i)=>({cwd,id:ids[i],turns:openCodeTurns(rows.filter(r=>r.batch===i))}))
}

export function sessionContent(source:SessionSource,preview=false,streamPreview=false) {
  let {cwd}=source
  let id:string|undefined
  let guardian=false
  const turns:Turn[]=[]
  if(source.client==='cursor'&&source.file.includes('state.vscdb#cursor-')) {
    for(const row of cursorMessages(source.file,preview)) {
      const role=row.role ?? row.type
      turns.push(...turn(role===1?'user':role===2||role==='ai'?'assistant':role,row.text??row.message,row.timestamp))
    }
    return turns.length?{cwd,turns,id:source.file.split('#cursor-').pop()}:undefined
  }
  if(source.generic) {
    const jsonl=source.file.endsWith('.jsonl')
    const raw=jsonl?'':readSafe(source.file,32*1024*1024)
    if(!jsonl && !raw) return
    const add=(role:unknown,content:unknown,time?:unknown)=>{
      for(const t of turn(role,content,time)) turns.push({...t,text:redact(t.text)})
    }
    if(/\.md$/i.test(source.file)) add('user',raw)
    else {
      let values:Iterable<any>
      if(jsonl) values=fileRecords(source.file)
      else {
        try {const obj=JSON.parse(raw);values=Array.isArray(obj)?obj:Array.isArray(obj?.messages)?obj.messages:[obj]} catch {return}
      }
      for(const row of values) {
        if(!row || row.isSidechain || row.isMeta) continue
        const msg=row.message ?? row
        if(msg.role) add(msg.role,msg.content,row.timestamp)
        else if(source.client==='gemini' && ['gemini','user'].includes(row.type)) add(row.type==='gemini'?'assistant':'user',typeof row.content==='string'?row.content:row.content?.map?.((b:any)=>b.text).filter(Boolean).join('\n'),row.timestamp)
        else if(row.type==='user.message'||row.type==='assistant.message') add(row.type.split('.')[0],row.data?.content)
        if(preview && turns.length>=2) break
      }
    }
    return turns.length?{cwd,turns,id}:undefined
  }
  if(source.exported) {
    const fd=fs.openSync(source.file,'r')
    try {
      const data=Buffer.alloc(preview?Math.min(source.size,8192):source.size)
      const text=data.subarray(0,fs.readSync(fd,data)).toString('utf8').trim()
      turns.push(...markdownTurns(text))
      if(!turns.length && !source.externalMarkdown) turns.push(...turn('user',text))
      return {cwd,turns,id}
    } finally {fs.closeSync(fd)}
  }
  const add=(role:unknown,content:unknown,time?:unknown)=>turns.push(...turn(role,content,time))
  if(source.client==='opencode') {
    const at=source.file.lastIndexOf('#')
    const id=source.file.slice(at+1)
    const rows=sql(source.file.slice(0,at),openCodeText(id,preview))
    return {cwd,turns:openCodeTurns(rows),id}
  }
  let raw:string|Buffer|undefined
  if(source.client==='vanish') {
    // Finder and launchd often omit Homebrew's bin directory.
    const zstd=['/opt/homebrew/bin/zstd','/usr/local/bin/zstd'].find(f=>fs.existsSync(f))??'zstd'
    raw=execFileSync(zstd,['-dc','--',source.file],{
      encoding:'utf8',timeout:3000,maxBuffer:48*1024*1024,stdio:['ignore','pipe','pipe']
    })
  } else if(preview && !streamPreview) {
    const fd=fs.openSync(source.file,'r')
    try {const bytes=Buffer.allocUnsafe(512*1024); raw=bytes.subarray(0,fs.readSync(fd,bytes))}
    finally {fs.closeSync(fd)}
  }
  for(const entry of raw===undefined?fileRecords(source.file,source.client==='codex'):records(raw)) {
    if(!entry || entry.isSidechain || entry.isMeta) continue
    const p=entry.payload
    if(source.client==='vanish') {
      if(entry.type==='session') {
        if(entry.delegationDepth>0) return
        cwd=entry.cwd
      }
      if(entry.type==='user/message') add('user',entry.data?.content)
      if(entry.type==='assistant/message') add('assistant',entry.data?.message?.content)
    }
    if(source.client==='antigravity') {
      cwd ??= entry.cwd || entry.workspace_root
      if(entry.type==='USER_INPUT' && entry.source==='USER_EXPLICIT') add('user',entry.content)
      if(entry.type==='PLANNER_RESPONSE' && entry.source==='MODEL') add('assistant',entry.content)
    }
    if(source.client==='codex') {
      if(entry.type==='session_meta') {
        if(internalCodex(p)) return
        cwd=p?.cwd
        id=typeof p?.id==='string'?p.id:undefined
      }
      if(entry.type==='response_item' && p?.type==='message' && p.phase!=='commentary') {
        if(p.role==='assistant' && /^\s*\{\s*"outcome"\s*:\s*"allow"\s*\}\s*$/.test(textOf(p.content))) guardian=true
        add(p.role,p.content,entry.timestamp)
      }
    }
    if(source.client==='claude' && ['user','assistant'].includes(entry.type) && entry.message) {
      cwd ??= entry.cwd
      id ??= typeof entry.sessionId==='string'?entry.sessionId:path.basename(source.file,'.jsonl')
      add(entry.message.role,entry.message.content,entry.timestamp)
    }
    if(preview && turns.some(t=>t.role==='user') && turns.some(t=>t.role==='assistant')) break
  }
  if(guardian && !turns.some(t=>t.role==='assistant')) return
  return {cwd,turns,id:id ?? (source.client==='antigravity'?source.file.split(path.sep).at(-4):undefined)}
}

export function findSession(input:string,sources=sessionSources(true)) {
  if(path.isAbsolute(input)) return sources.find(source=>source.file===path.resolve(input))
  const matches=sources.filter(source=>{
    try {return sessionContent(source,true)?.id===input} catch {return false}
  })
  if(matches.length>1) throw Error('会话 ID 不唯一，请指定路径')
  return matches[0]
}

export function sessionMarkdown(turns:Turn[]) {
  return turns.map(({role,text})=>(role==='user'?'用户':'助手')+'：'+redact(text)).join('\n')
}

export function extraTranscript(root:string,client:string,file?:string) {
  const source=file && sessionSources(true).find(item=>item.client===client && item.file===path.resolve(file))
  if(!source || ignoredSessions().has(sessionKey(source.file))) throw Error('请指定该 Agent 的有效 --session')
  const content=sessionContent(source)
  if(!content?.cwd || workingRepo(content.cwd)?.root!==root) throw Error('该会话无法确认属于当前工作树')
  const archive=sessionMarkdown(content.turns)
  if(!archive) throw Error('该会话没有可提炼的对话')
  return {...source,archive,chunks:archive.slice(-100000).match(/[\s\S]{1,20000}/g) ?? []}
}
