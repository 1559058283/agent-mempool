import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {claudeHome,codexHome,sessionMarkdown} from './session-sources.js'
import {safePath,userHome} from './agent-registry.js'
import {create,local,type Repo} from './store.js'
import {archiveFull,recentRounds,sessionDocument,type UniversalSession} from './session-ir.js'
import {depositConversation} from './inject.js'

const quote=(s:string)=>"'"+s.replaceAll("'","'\\''")+"'"
type Context={scope:string,repo?:Repo}
type Delivery={file?:string,resume?:string,reference?:string,instruction?:string,sessionId?:string,desktopVisibility?:string,coverage?:string,archivePath?:string}
export type SessionExporter=(s:UniversalSession,ctx:Context)=>Delivery|Promise<Delivery>
function nativeDirectory(root:string,...parts:string[]) {
  const dir=path.resolve(root,...parts)
  let current=path.parse(dir).root
  for(const part of dir.slice(current.length).split(path.sep)) {
    current=path.join(current,part)
    if(!fs.existsSync(current)) fs.mkdirSync(current,{mode:0o700})
    if(!safePath(current)||!fs.statSync(current).isDirectory()) throw Error('会话目录无效')
  }
  return dir
}
function nativeTurns(s:UniversalSession,repo?:Repo) {
  if(s.turns.reduce((n,t)=>n+t.text.length,0)<=120000) return {turns:s.turns,prefix:''}
  const {archivePath,pointer}=archiveFull(s,repo)
  const turns=recentRounds(s.turns)
  const total=s.turns.filter(t=>t.role==='user').length
  const kept=turns.filter(t=>t.role==='user').length
  const omitted=s.turns.length-turns.length
  const coverage=omitted
    ? `原 ${total} 个用户轮，已迁入最近 ${kept} 轮；省略 ${total-kept} 轮，共 ${omitted} 条早期消息。`
    : `已迁入全部 ${turns.length} 条消息。`
  return {turns,coverage,archivePath,prefix:coverage+'\n'+pointer+'\n'}
}
const claude:SessionExporter=(s,{scope,repo})=>{
  const project=repo?.root||s.cwd
  const cwd=scope==='project'?project:userHome(),encoded=cwd.replace(/[^a-zA-Z0-9]/g,'-')
  if(encoded.length>200) throw Error('项目路径超过 Claude 短目录编码长度')
  const dir=nativeDirectory(claudeHome(),'projects',encoded)
  const sessionId=randomUUID(),timestamp=new Date().toISOString(),heading='[导入自 '+s.sourceClient+'] '+s.title
  let parentUuid:string|null=null
  const {turns,prefix,coverage,archivePath}=nativeTurns(s,repo)
  const rows=turns.map((t,i)=>{
    const text=(i?'':prefix+'关联项目：'+project+'\n')+t.text
    const message=t.role==='user'?{role:t.role,content:text}:{type:'message',id:'msg_'+randomUUID(),role:t.role,model:'<synthetic>',
      content:[{type:'text',text}],stop_reason:'end_turn',stop_sequence:null,usage:{input_tokens:0,output_tokens:0}}
    const row={type:t.role,uuid:randomUUID(),parentUuid,sessionId,cwd,timestamp:t.timestamp||timestamp,isSidechain:false,userType:'external',version:'2.1.234',message}
    parentUuid=row.uuid
    return JSON.stringify(row)
  })
  rows.push(JSON.stringify({type:'custom-title',sessionId,customTitle:heading}))
  const file=path.join(dir,sessionId+'.jsonl')
  create(file,rows.join('\n')+'\n')
  const history=path.join(claudeHome(),'history.jsonl')
  try {
    const flags=fs.constants
    const fd=fs.openSync(history,flags.O_RDWR|flags.O_APPEND|flags.O_CREAT|flags.O_NOFOLLOW|flags.O_NONBLOCK,0o600)
    try {
      const stat=fs.fstatSync(fd)
      if(!stat.isFile() || stat.nlink!==1) throw Error('Claude 历史索引须为普通文件')
      const last=Buffer.alloc(1)
      const separator=stat.size && fs.readSync(fd,last,0,1,stat.size-1) && last[0]!==10?'\n':''
      const entry={display:heading,pastedContents:{},timestamp:Date.parse(timestamp),project:cwd,sessionId}
      const line=Buffer.from(separator+JSON.stringify(entry)+'\n')
      if(fs.writeSync(fd,line)!==line.length) throw Error('历史索引写入不完整')
    } finally { fs.closeSync(fd) }
  } catch(error) {fs.unlinkSync(file);throw error}
  return {file,sessionId,coverage,archivePath,resume:'cd '+(scope==='home'?'~':quote(cwd))+' && claude --resume '+sessionId}
}

const codex:SessionExporter=(s,{repo})=>{
  const sessionId=randomUUID(),cwd=repo?.root||s.cwd,now=new Date().toISOString()
  const dir=nativeDirectory(codexHome(),'sessions',...now.slice(0,10).split('-'))
  const file=path.join(dir,'rollout-'+now.slice(0,19).replaceAll(':','-')+'-'+sessionId+'.jsonl')
  const rows:string[]=[]
  function add(type:string,payload:object,timestamp=now) {rows.push(JSON.stringify({type,payload,timestamp}))}
  add('session_meta',{id:sessionId,cwd,timestamp:now,originator:'agent-mempool',cli_version:'0.170.0',source:'cli',model_provider:'openai',base_instructions:{text:''}})
  let turnId='',answer=''
  function complete(){if(turnId) add('event_msg',{type:'task_complete',turn_id:turnId,last_agent_message:answer||null})}
  const {turns,prefix,coverage,archivePath}=nativeTurns(s,repo)
  for(const [i,t] of turns.entries()) {
    const stamp=t.timestamp||now
    if(!turnId||t.role==='user') {
      complete();turnId=randomUUID();answer=''
      add('event_msg',{type:'task_started',turn_id:turnId,started_at:Math.floor(Date.parse(stamp)/1000),collaboration_mode_kind:'default'},stamp)
    }
    const text=(i?'':prefix)+t.text
    add('response_item',{type:'message',role:t.role,content:[{type:t.role==='user'?'input_text':'output_text',text}]},stamp)
    if(t.role==='user') add('event_msg',{type:'user_message',message:text,images:[],local_images:[],text_elements:[]},stamp)
    else {answer=text;add('event_msg',{type:'agent_message',message:text},stamp)}
  }
  complete();create(file,rows.join('\n')+'\n')
  return {file,sessionId,coverage,archivePath,resume:'cd '+quote(cwd)+' && codex resume '+sessionId,desktopVisibility:'unverified'}
}

const antigravity:SessionExporter=async(s,{repo})=>{
  if(!repo) throw Error('Antigravity 投放须选择本地 Git 项目')
  const {archivePath,pointer}=archiveFull(s,repo)
  const coverage=await depositConversation(repo,sessionMarkdown(s.turns),s.archiveRef!,pointer)
  return {archivePath,coverage,instruction:'请调用 memory_wakeup，cwd 为 '+repo.root+'，client 为 antigravity，auto_pack 为 false，读取刚导入的会话。'}
}
const targets=['cursor','windsurf','trae','gemini','hermes','opencode']
export function exporter(target:string):SessionExporter {
  if(target==='claude') return claude
  if(target==='codex') return codex
  if(target==='antigravity') return antigravity
  if(!targets.includes(target)) throw Error('未知目标 AI')
  return s=>{
    const slug=s.title.replace(/[^\p{L}\p{N}]+/gu,'-').slice(0,42)||'chat'
    const file=local('exports',target,new Date().toISOString().slice(0,10)+'-'+slug+'-'+randomUUID()+'.md')
    create(file,sessionDocument(s))
    return {file,reference:(target==='cursor'?'@':'')+file}
  }
}
