import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {findSession,sessionContent,type SessionSource,type Turn} from './session-sources.js'
import {ignoredSessions,sessionKey} from './session-selection.js'
import {indexedTitles} from './import-library.js'
import {safePath} from './agent-registry.js'
import {create,home,local,redact,type Repo} from './store.js'

export interface UniversalSession {
  version:1; id:string; sourceClient:string; cwd:string; title:string
  createdAt:string; updatedAt:string; turns:Turn[]; archiveRef?:string
}

export function readSession(input:string,sources:SessionSource[],fallbackCwd:string):UniversalSession {
  let source=findSession(input,sources)
  if(!source && path.isAbsolute(input) && input.endsWith('.md') && safePath(input)) {
    const st=fs.lstatSync(input)
    if(st.isFile() && st.nlink===1) source={client:'cursor',exported:true,externalMarkdown:true,file:input,size:st.size,mtime:st.mtimeMs}
  }
  if(!source||ignoredSessions().has(sessionKey(source.file))) throw Error('请选择有效且未忽略的本机会话')
  if(source.generic && source.file.endsWith('.md')) throw Error('请在记忆页导入长期笔记')
  const data=sessionContent(source)
  if(!data?.turns.length) throw Error('会话没有可迁移的对话正文')
  const updatedAt=new Date(source.mtime).toISOString()
  const indexed=source.client==='codex' && data.id ? indexedTitles().get(data.id) : undefined
  const title=redact(indexed||source.title||data.turns.find(t=>t.role==='user')?.text||'会话').split('\n')[0].slice(0,100)
  return {version:1,id:redact(data.id||createHash('sha256').update(source.file).digest('hex')),sourceClient:source.client,
    cwd:redact(data.cwd||fallbackCwd),title,createdAt:data.turns[0].timestamp||updatedAt,updatedAt,turns:data.turns}
}
export function sessionDocument(s:UniversalSession) {
  return '<!-- agent-mempool session v1 -->\n# '+s.title+'\n\n'+s.turns.map(t=>'## '+(t.role==='user'?'User':'Assistant')+'\n\n'+
    t.text.split('\n').map(line=>'> '+line).join('\n')).join('\n\n')+'\n'
}
export function archiveFull(s:UniversalSession,r?:Repo) {
  const doc=sessionDocument(s),hash=createHash('sha256').update(doc).digest('hex')
  const file=local('archive',r?.name??'unscoped',r?.id??s.sourceClient,'migration-'+hash+'.md')
  try {create(file,doc)} catch(error) {
    if((error as NodeJS.ErrnoException).code!=='EEXIST'||fs.readFileSync(file,'utf8')!==doc) throw error
  }
  s.archiveRef=path.relative(home,file)
  return {archivePath:file, pointer:'完整归档：'+file+'\nmemory_read 路径：'+s.archiveRef}
}
export function recentRounds(turns:Turn[]) {
  let users=0
  for(let i=turns.length-1;i>=0;i--) if(turns[i].role==='user' && ++users===40) return turns.slice(i)
  return turns
}
