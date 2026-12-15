import {pathToFileURL} from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {entries,safePath,userHome} from './agent-registry.js'

type Turn={id:string,start:number,at:number,output:number,done:boolean,percent?:number}
export type TurnState={turn?:Turn,ending?:Turn,lastMessage?:string,lastOutput?:number,answer?:boolean}
export function observe(state:TurnState,client:string,r:any,at:number) {
  if(!Number.isFinite(at)) return
  const p=r.payload??r.data??{}, type=r.type
  function start(id:string){
    state.turn={id,start:at,at,output:0,done:false}
    delete state.lastMessage
    delete state.lastOutput
  }
  function finish(){
    if(!state.turn||state.turn.done) return
    state.turn.done=true;state.turn.at=at;state.ending={...state.turn}
  }
  const t=state.turn
  if(client==='codex'){
    if(type==='event_msg' && p.type==='task_started') start(p.turn_id)
    if(t && !t.done && type==='response_item' && p.type==='function_call' &&
      /^(?:mcp__)?(?:codex[-_]pacer(?:[-_]progress)?|mem_progress)__report_progress$/.test(p.name) &&
      (!p.turn_id || p.turn_id===t.id)) {
      try {
        const {percent}=JSON.parse(p.arguments)
        if(Number.isInteger(percent) && percent>=0 && percent<=100) {t.percent=percent;t.at=at}
      } catch {}
    }
    if(!t||p.turn_id!==t.id) return
    const item=p.item
    if(!t.done && p.type==='item_completed' && item?.type==='McpToolCall' &&
      item.status==='completed' && item.tool==='report_progress' &&
      ['pacer_progress','codex-pacer_pacer_progress'].includes(item.server)){
      const percent=item.arguments?.percent
      if(Number.isInteger(percent) && percent>=0 && percent<=100){t.percent=percent;t.at=at}
    }
    if(type==='token_usage_record' && Number.isSafeInteger(p.turn_token_usage?.output_tokens)){
      t.output=Math.max(t.output,p.turn_token_usage.output_tokens);t.at=at
    }
    if(type==='event_msg' && p.type==='task_complete') finish()
    if(type==='event_msg' && p.type==='turn_aborted') delete state.turn
  } else if(client==='claude'){
    if(r.isSidechain||r.isMeta) return
    if(type==='user' && (typeof r.message?.content==='string'||r.message?.content?.some?.((b:any)=>b.type==='text'))) start(r.uuid)
    if(type!=='assistant'||!t||t.done) return
    const m=r.message,n=m?.usage?.output_tokens
    if(m?.id && Number.isSafeInteger(n)&&n>=0){
      t.output+=n-(state.lastMessage===m.id?(state.lastOutput??0):0)
      state.lastMessage=m.id;state.lastOutput=n;t.at=at
    }
    if(m?.stop_reason==='end_turn') finish()
  } else if(client==='antigravity'){
    if(type==='USER_INPUT' && r.source==='USER_EXPLICIT'){start(String(r.step_index));state.answer=false;return}
    if(!t||t.done) return
    if(type==='ERROR_MESSAGE'){delete state.turn;return}
    if(type==='PLANNER_RESPONSE' && r.source==='MODEL' && Number.isSafeInteger(r.output_tokens)){
      const step=String(r.step_index)
      t.output+=r.output_tokens-(state.lastMessage===step?(state.lastOutput??0):0)
      state.lastMessage=step;state.lastOutput=r.output_tokens;t.at=at
      state.answer=r.status==='DONE' && !r.tool_calls?.length
    } else if(type!=='CHECKPOINT' && type!=='SYSTEM_MESSAGE') state.answer=false
  } else {
    if(type==='turn/start') start(String(p.turn))
    if(!t||t.id!==String(p.turn)) return
    if(type==='assistant/message' && Number.isSafeInteger(p.usage?.outputTokens)){
      const msg=String(p.step)
      t.output+=p.usage.outputTokens-(state.lastMessage===msg?(state.lastOutput??0):0)
      state.lastMessage=msg;state.lastOutput=p.usage.outputTokens;t.at=at
    }
    if(type==='turn/end'){if(p.reason?.kind==='completed') finish();else delete state.turn}
  }
}

// Harness stores compressed v4 logs. Re-read only a recently changed, bounded root log.
const cache=new Map<string,{mtime:number,state:TurnState}>()
let checked=0
export function harnessTurns(now:number):TurnState[]{
  if(now-checked<4000 && now>=checked) return [...cache.values()].map(v=>v.state)
  checked=now
  const root=path.join(process.env.DSH_HOME??path.join(userHome(),'.dsh'),'sessions')
  const found=new Set<string>()
  for(const w of entries(root).filter(e=>e.isDirectory())) for(const s of entries(path.join(root,w.name)).filter(e=>e.isDirectory())){
    const file=path.join(root,w.name,s.name,'session.v4.jsonl.zstd')
    const st=fs.lstatSync(file,{throwIfNoEntry:false})
    if(!st?.isFile()||st.nlink!==1||st.size>8*1024*1024||now-st.mtimeMs>300000||!safePath(file)) continue
    found.add(file)
    if(cache.get(file)?.mtime===st.mtimeMs) continue
    try {
      const raw=execFileSync('zstd',['-dc','--',file],{encoding:'utf8',timeout:1500,maxBuffer:24*1024*1024,stdio:['ignore','pipe','ignore']})
      const state:TurnState={}
      for(const line of raw.split('\n')){
        if(!line) continue
        const r=JSON.parse(line)
        if(r.type==='session'&&(r.version!==4||r.delegationDepth>0)) break
        observe(state,'deepseek',r,r.time)
      }
      cache.set(file,{mtime:st.mtimeMs,state})
    } catch { /* Incomplete compressed frames are retried on the next append. */ }
  }
  for(const key of cache.keys()) if(!found.has(key)) cache.delete(key)
  return [...cache.values()].map(v=>v.state)
}

export function idleAntigravity(dir:string):Set<string> {
  const file=path.join(dir,'conversation_summaries.db')
  if(!safePath(file)) return new Set()
  const wal=fs.existsSync(file+'-wal')
  if(wal&&(!safePath(file+'-wal')||!safePath(file+'-shm'))) return new Set()
  try {
    const uri=pathToFileURL(file).href+(wal?'?mode=ro':'?mode=ro&immutable=1')
    const sql="SELECT conversation_id FROM conversation_summaries WHERE status='CASCADE_RUN_STATUS_IDLE' AND not_fully_idle=0 AND nesting_depth=0 ORDER BY last_modified_time DESC LIMIT 128"
    return new Set(execFileSync('sqlite3',['-readonly',uri,sql],{encoding:'utf8',timeout:1200,stdio:['ignore','pipe','ignore']}).trim().split('\n'))
  } catch {return new Set()}
}
