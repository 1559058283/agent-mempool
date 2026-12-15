import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {entries,safePath,userHome} from './agent-registry.js'
import type {SessionSource} from './session-sources.js'

const validId=/^[\w-]{1,128}$/
function query(db:string,sql:string):any[] {
  if(!safePath(db)||!fs.lstatSync(db).isFile()) return []
  const wal=db+'-wal'
  if(fs.existsSync(wal)&&![wal,db+'-shm'].every(safePath)) return []
  const url=pathToFileURL(db)
  // A closed WAL database may have no SHM; prevent SQLite creating side files on open.
  const header=Buffer.alloc(1),fd=fs.openSync(db,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW)
  try {fs.readSync(fd,header,0,1,18)} finally {fs.closeSync(fd)}
  url.search=!fs.existsSync(wal)&&header[0]===2?'mode=ro&immutable=1':'mode=ro'
  const raw=execFileSync('sqlite3',['-readonly','-json',url.href,sql],{encoding:'utf8',timeout:3000,maxBuffer:64*1024*1024,stdio:['ignore','pipe','ignore']})
  return raw.trim()?JSON.parse(raw):[]
}
const chatKey='workbench.panel.aichat.view.aichat.chatdata'
export function cursorSources():SessionSource[] {
  const root=path.join(userHome(),'Library/Application Support/Cursor/User')
  const dirs=[path.join(root,'globalStorage'),...entries(path.join(root,'workspaceStorage')).filter(e=>e.isDirectory()).map(e=>path.join(root,'workspaceStorage',e.name))]
  const result:SessionSource[]=[]
  for(const dir of dirs) {
    const db=path.join(dir,'state.vscdb')
    if(!safePath(db)) continue
    const stat=fs.statSync(db)
    function add(key:string,title:unknown,time:unknown) {
      result.push({client:'cursor',file:db+'#cursor-'+key,title:typeof title==='string'?title:undefined,mtime:Number(time)||stat.mtimeMs,size:0})
    }
    try {
      for(const row of query(db,`SELECT substr(key,14) id,json_extract(value,'$.name') title,json_extract(value,'$.lastUpdatedAt') stamp
        FROM cursorDiskKV WHERE key GLOB 'composerData:*' AND json_valid(value) AND
        (json_array_length(value,'$.conversation')>0 OR json_array_length(value,'$.fullConversationHeadersOnly')>0)`))
        if(validId.test(row.id)) add('composer-'+row.id,row.title,row.stamp)
    } catch { /* Other Cursor versions can still expose workspace chats. */ }
    try {
      for(const row of query(db,`SELECT t.key idx,json_extract(t.value,'$.chatTitle') title FROM ItemTable i,
        json_each(i.value,'$.tabs') t WHERE i.key='${chatKey}' AND json_array_length(t.value,'$.bubbles')>0`))
        if(Number.isSafeInteger(row.idx)) add('tab-'+row.idx,row.title,null)
    } catch { /* Missing tables and locked profiles are unavailable sources. */ }
  }
  return result
}
export function cursorMessages(file:string,preview:boolean) {
  const split=file.lastIndexOf('#cursor-'), db=file.slice(0,split), key=file.slice(split+8)
  try {
    if(key.startsWith('tab-')&&/^tab-\d+$/.test(key)) {
      return query(db,`SELECT json_extract(value,'$.tabs[${Number(key.slice(4))}].bubbles') data FROM ItemTable WHERE key='${chatKey}'`)
        .flatMap(row=>JSON.parse(row.data||'[]'))
    }
    const id=key.slice(9)
    if(!key.startsWith('composer-')||!validId.test(id)) return []
    const result=query(db,`SELECT json_extract(value,'$.conversation') conversation,json_extract(value,'$.fullConversationHeadersOnly') headers
      FROM cursorDiskKV WHERE key='composerData:${id}'`)[0]
    if(!result) return []
    const conversation=JSON.parse(result.conversation||'[]')
    if(conversation.length) return conversation
    const headers=JSON.parse(result.headers||'[]')
    // Keep the header order; SQLite key order is unrelated to conversation order.
    const rows=query(db,`SELECT substr(key,${('bubbleId:'+id+':').length+1}) id,json_extract(value,'$.type') type,json_extract(value,'$.text') text
      FROM cursorDiskKV WHERE key GLOB 'bubbleId:${id}:*' AND json_valid(value)`)
    const byId=new Map(rows.map(row=>[row.id,row]))
    const messages=headers.map((h:any)=>byId.get(h.bubbleId))
    if(messages.some((row:any)=>!row)) throw Error('Cursor 会话缺少气泡记录')
    return preview?messages.slice(0,8):messages
  } catch(error) {if(!preview) throw Error('Cursor 会话当前无法完整读取');return []}
}
