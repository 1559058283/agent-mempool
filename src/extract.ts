import {forbidden,safePath} from './agent-registry.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createInterface} from 'node:readline'
import {ignoredSessions,sessionKey} from './session-selection.js'
import {cleanText} from './evidence.js'

type Client = 'codex' | 'claude'
export function* logs(root:string,only?:string):Generator<string> {
  // The hint can prune a subtree. It must never become the path we open.
  if(only!==undefined && !only.startsWith(root+path.sep)) return
  if (!safePath(root)) return
  for (const entry of fs.readdirSync(root,{withFileTypes:true})) {
    if(entry.name.startsWith('.')||forbidden(entry.name)) continue
    const file=path.join(root,entry.name)
    if (entry.isDirectory() && entry.name!=='subagents') yield* logs(file,only)
    if (entry.isFile() && (only===undefined || file===only) && entry.name.endsWith('.jsonl')) yield file
  }
}
export function internalCodex(meta:any) {
  return Boolean(meta?.source?.subagent) || /guardian|review/i.test(String(meta?.originator || ''))
}
export async function extract(root:string|undefined,from='auto',session?:string,signal?:AbortSignal, keepArchive=false, allowIncomplete=false, archiveLimit=Infinity) {
  if (!['auto','codex','claude'].includes(from)) throw Error('--from 必须为 auto、codex 或 claude')
  const candidates=(session?[fs.realpathSync(session)]:[
    ...(from==='claude'?[]:logs(path.join(process.env.CODEX_HOME || path.join(os.homedir(),'.codex'),'sessions'))),
    ...(from==='codex'?[]:logs(path.join(process.env.CLAUDE_HOME || path.join(os.homedir(),'.claude'),'projects')))
  ]).map(file=>({file,stat:fs.statSync(file)})).sort((a,b)=>b.stat.mtimeMs-a.stat.mtimeMs)
  const ignored=ignoredSessions()
  if(!root && !session) throw Error('请指定会话')
  const worktree=root?fs.realpathSync(root):undefined
  const locations=new Map<string,boolean>()
  function belongs(cwd:unknown) {
    if(!worktree) return true
    if(typeof cwd!=='string' || !path.isAbsolute(cwd)) return false
    const known=locations.get(cwd)
    if(known!==undefined) return known
    const matches=inside(cwd)
    locations.set(cwd,matches)
    return matches
  }
  function inside(cwd:string) {
    if(!worktree) return false
    try {
      let dir=fs.realpathSync(cwd)
      while(dir!==worktree && dir.startsWith(worktree+path.sep)) {
        if(fs.existsSync(path.join(dir,'.git'))) return false
        dir=path.dirname(dir)
      }
      return dir===worktree
    } catch {return false}
  }
  for (const {file,stat} of candidates) {
    if (!stat.isFile() || ignored.has(sessionKey(file)) || !file.endsWith('.jsonl') || file.split(path.sep).includes('subagents')) continue
    let client:Client|undefined, cwd:string|undefined, internal=false, user=false, answer=false, guardian=false
    const chunks:string[]=['']
    const archived:string[]=[]
    let archivedLength=0
    const recent:{entries:{text:string,tool:boolean}[],chars:number,toolChars:number}[]=[]
    let turn={entries:[] as {text:string,tool:boolean}[],chars:0,toolChars:0}
    const append=(text:string)=>{
      while(text.length) {
        const index=chunks.length-1
        const room=20000-chunks[index].length
        chunks[index]+=text.slice(0,room)
        text=text.slice(room)
        if(text) chunks.push('')
        if(chunks.length>5) chunks.shift()
      }
    }
    const add=(role:string,body:unknown,limit=Infinity)=>{
      if(typeof body!=='string') return
      const clean=cleanText(body)
      if(!clean) return
      if(role==='助手' && /^\s*\{\s*"outcome"\s*:\s*"allow"\s*\}\s*$/.test(body)) {
        guardian=true
        return
      }
      if(role==='用户') {
        user=true
        if(turn.entries.length) recent.push(turn)
        turn={entries:[],chars:0,toolChars:0}
        if(recent.length>=5) for(const entry of recent.shift()!.entries) {
          if(!entry.tool) append(entry.text)
        }
      }
      if(role==='助手') answer=true
      const tool=role==='工具结果'
      if(tool && turn.toolChars>=2500) return
      if(keepArchive && (role==='用户' || role==='助手')) {
        const entry=role+'：'+(Number.isFinite(archiveLimit)?clean.slice(-(archiveLimit-4)):clean)+'\n'
        archived.push(entry)
        archivedLength+=entry.length
        while(archived.length>1 && archivedLength>archiveLimit) {
          const excess=archivedLength-archiveLimit
          if(archived[0].length>excess) {
            archived[0]=archived[0].slice(excess)
            archivedLength-=excess
          } else archivedLength-=archived.shift()!.length
        }
      }
      const text=role+'：'+clean.slice(0,tool?limit:100000)+'\n'
      if(tool) turn.toolChars+=text.length
      turn.entries.push({text,tool})
      turn.chars+=text.length
      // shortcut: bound a single unusually large turn; expand only if models can ingest larger windows.
      while(turn.chars>105000 && turn.entries.length>1) {
        const toolIndex=turn.entries.findIndex(entry=>entry.tool)
        turn.chars-=turn.entries.splice(Math.max(0,toolIndex),1)[0].text.length
      }
    }
    for await (const line of createInterface({input:fs.createReadStream(file,{end:Math.max(0,stat.size-1),signal}),crlfDelay:Infinity})) {
      signal?.throwIfAborted()
      let entry
      try {entry=JSON.parse(line)} catch {continue}
      if (!entry || typeof entry!=='object') continue
      const p=entry.payload
      if(entry.type==='session_meta') {
        client='codex'
        cwd=p?.cwd
        internal=internalCodex(p)
      }
      if(entry.isSidechain===true) continue
      if (['user','assistant'].includes(entry.type) && entry.message) {
        client='claude'
        cwd ??= entry.cwd
      }
      if(internal || (client && from!=='auto' && client!==from)) break
      if(cwd && !belongs(cwd)) break
      const message=entry.message || (entry.type==='response_item' && p?.type==='message' ? p : undefined)
      if (message && ['user','assistant'].includes(message.role)) {
        const role=message.role==='user'?'用户':'助手'
        if(typeof message.content==='string') add(role,message.content)
        if(Array.isArray(message.content)) {
          const blocks=message.content.filter((item:any)=>['text','input_text','output_text'].includes(item?.type))
          if(p?.phase!=='commentary') add(role,blocks.map((item:any)=>item.text).join('\n'))
          for(const item of message.content) {
            if(item?.type==='tool_use') add('工具',item.name,500)
            if(item?.type==='tool_result') add('工具结果',typeof item.content==='string'?item.content:JSON.stringify(item.content),500)
          }
        }
      }
      if(entry.type==='response_item' && ['function_call','custom_tool_call'].includes(p?.type)) add('工具',p.name,500)
      if(entry.type==='response_item' && ['function_call_output','custom_tool_call_output'].includes(p?.type)) add('工具结果',p.output,500)
    }
    if(client && belongs(cwd) && user && (answer || allowIncomplete && !guardian) && !internal && (from==='auto'||from===client)) {
      for(const item of [...recent,turn]) for(const entry of item.entries) append(entry.text)
      return {file,client,mtime:stat.mtimeMs,size:stat.size,chunks,transcript:chunks.join(''),archive:archived.join('')}
    }
  }
  throw Error('找不到属于当前工作树的有效主会话')
}
