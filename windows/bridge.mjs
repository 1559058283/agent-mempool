// One JSON line per command. Never send a connecting code in process arguments.
import {createInterface} from 'node:readline'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {antigravityQuota} from '../dist/antigravity-quota.js'
import {peerTools,sendFile,colleague} from '../dist/colleagues.js'
import {usage} from '../dist/usage.js'
import {redact} from '../dist/store.js'
const emit=(kind,data,request)=>console.log(JSON.stringify({kind,data,request}))
const peers=peerTools()
let pair,closing=false
const listeners=new Map()
function listen({id,label}){
  if(closing||listeners.has(id))return
  const child=spawn(process.execPath,['--optimize-for-size',fileURLToPath(new URL('../dist/cli.js',import.meta.url)),'colleague','desktop',id],{windowsHide:true,stdio:['pipe','pipe','ignore']})
  listeners.set(id,child)
  child.stdin.on('error',()=>{})
  createInterface({input:child.stdout}).on('line',line=>{
    if(line==='FILE_FAILED')emit('error','receive')
    if(line.startsWith('RECEIVED ')){
      try{
        const parts=JSON.parse(line.slice(9)).split(/[\\/]/)
        const folder=parts.at(-2),file=parts.at(-1)
        if(!/^Received-[\p{L}\p{N}_ -]+$/u.test(folder)||!file)throw Error()
        emit('received',{sender:label,folder,file})
      }catch{emit('received',true)}
    }
  })
  child.on('exit',()=>{listeners.delete(id)})
}
async function handle({op,id,text,engine}) {
  if(op==='reviewCount'){
    emit(op,(await import('../dist/dream.js')).pendingDreams().length)
  }else if(op==='reviews'||op==='decide'){
    const {pendingDreams,dream}=await import('../dist/dream.js')
    if(op==='decide'){
      if(!['approve','reject'].includes(text)||!id||!pendingDreams().some(d=>d.id===id))throw Error()
      await dream([text,id],{})
    }
    emit(op,pendingDreams().map(({id,title,repo,action,body,before,reason,verified_source,evidence})=>({
      id,title,repo:repo.split(/[\\/]/).at(-1),action,body,before,reason,verified:verified_source,
      evidence:evidence.map(e=>[e.archive_ref,e.code_ref,e.symbol].filter(Boolean).join(' · '))
    })))
  }else if(op==='sharing'){
    const {action,keys=[]}=JSON.parse(text)
    if(!['scope-layers','scope-none','engines-set','audit-on','audit-off','zev-on','zev-off','backend-on','backend-off'].includes(action)||
       !Array.isArray(keys)||keys.some(k=>typeof k!=='string'||k.includes(','))||
       (action==='scope-layers'&&keys.some(k=>!['project','personal','hot','cold'].includes(k))))throw Error()
    await colleague(action,id,keys,keys.join(','))
    emit(op,id)
    await handle({op:'list'})
  }else if(op==='nodes'||op==='scanNodes'||op==='saveNodes'){
    const {teamNodes}=await import('../dist/team.js')
    emit(op,await teamNodes(id,op==='saveNodes'?JSON.parse(text):undefined))
  }else if(op==='tasks'){
    const {deskTasks}=await import('../dist/desk-tasks.js')
    const args=text?JSON.parse(text):{}
    emit(op,await deskTasks([args.action??'list',args.id,args.revision],args.title??''))
  }else if(op==='desk'){
    const {desk}=await import('../dist/workbench.js')
    if(text==='on')await desk('on')
    emit(op,await desk(text==='off'?'off':'scan'))
  } else if(['links','suggest','add','notes','save','scan','archive'].includes(op)){
    const {library}=await import('./library.mjs')
    emit(op,await library(op,id,text))
  } else if(op==='update'){
    const res=await fetch('https://raw.githubusercontent.com/1559058283/agent-mempool/main/windows/version.txt',{signal:AbortSignal.timeout(8000)})
    const version=(await res.text()).trim()
    if(!res.ok||!/^\d+\.\d+\.\d+$/.test(version))throw Error()
    emit(op,version)
  } else if(op==='history'){
    const {searchHistory}=await import('../dist/search-history.js')
    const report=await searchHistory(id,text)
    emit(op,id?{...report,saved:id}:report)
  } else if(op==='meter'){
    const {codex_quota,claude_quota,today_usage,compact}=await usage()
    emit(op,{codex:codex_quota?.windows??[],tokens:today_usage.codex.total_tokens,
      claude:claude_quota?.windows??[],claudeTokens:today_usage.claude?.total_tokens??0,
      output:today_usage.codex.output+(today_usage.claude?.output??0),
      tasks:[...(compact?.tasks??[]).map(t=>({...t,done:false})),...(compact?.history??[]).slice(0,3).map(t=>({...t,done:true}))]
        .slice(0,12).map(({client,title,percent,start,at,output,done})=>({client,title,percent,start,at,output,done}))})
  } else if(op==='quota') emit(op,await antigravityQuota())
  else if(op==='list'){
    const rows=JSON.parse(await colleague('list','')).filter(r=>!r.expired)
    rows.forEach(listen)
    emit(op,rows.map(({id,label,canAsk,canSend,outgoing,history,allNotes,layers,notes,engines,peerZev,auditQuestion,backendDefault})=>({
      id,label,canAsk,canSend,outgoing,layers:[...(allNotes?['project']:[]),...(layers??[])],selected:notes?.length??0,
      engines,peerZev,auditQuestion,backendDefault,
      history:history?.map(({at,query,engine,outcome})=>({at,query,engine,outcome}))})))
  }
  else if(op==='send')emit(op,await sendFile(id,text))
  else if(op==='engines'){
    const names=await peers.invoke('memory_peer_engines',{peer_id:id})
    emit(op,{id,names:JSON.parse(names)})
  }
  else if(op==='ask')emit(op,{id,answer:redact(await peers.invoke('memory_ask_peer',{peer_id:id,question:text,engine}))})
  else if(op==='connect'){
    if(pair||!/^mp[23]:[\d.]+:\d{4,5}:[\w-]{43}$/.test(text))throw Error()
    const p=pair=spawn(process.execPath,['--optimize-for-size',fileURLToPath(new URL('../dist/cli.js',import.meta.url)),'peer','connect','--target-repo','Mac 同事'],{windowsHide:true,stdio:['pipe','pipe','ignore']})
    p.stdin.on('error',()=>{})
    p.stdin.end(text+'\n')
    let bound=false
    for await(const line of createInterface({input:p.stdout})){
      if(/^VERIFY [\w -]{3,32}$/.test(line))emit('verify',line.slice(7))
      if(['BOUND','PERSISTENT'].includes(line))bound=true
    }
    pair=undefined
    if(!bound)throw Error()
    emit(op,true)
    await handle({op:'list'})
  }
}
// A rapid selection replaces the pending read only. Never coalesce mutations.
const selected=new Map()
async function readSelection(msg){
  const op=msg.op
  const running=selected.has(op)
  selected.set(op,msg)
  if(running)return
  while(selected.has(op)){
    const current=selected.get(op)
    let result
    try{
      if(op==='tasktrace'){
        const {desk}=await import('../dist/workbench.js')
        result=(await desk('task',current.id)).sessions[0]
      }else{
        const {library}=await import('./library.mjs')
        result=await library('detail',current.id,current.text)
      }
    }catch{ /* No local paths or session data in errors. */ }
    if(selected.get(op)!==current)continue
    selected.delete(op)
    const token=Number.isSafeInteger(current.request)?current.request:undefined
    if(result)emit(op,result,token)
    else emit('error',op,token)
  }
}
const busy=new Set()
let history=Promise.resolve()
for await(const line of createInterface({input:process.stdin})){
  let msg
  try {msg=JSON.parse(line)} catch {continue}
  if(!msg)continue
  if(msg.op==='engines'){handle(msg).catch(()=>emit('error',msg.op));continue}
  if(msg.op==='tasktrace'||msg.op==='detail'){readSelection(msg);continue}
  if(msg.op==='history'){
    // A refresh must never drop a label save or report success for it.
    history=history.then(()=>handle(msg)).catch(()=>emit('error',msg.id?'historyLabel':'history'))
    continue
  }
  if(busy.has(msg.op))continue
  busy.add(msg.op)
  handle(msg).catch(()=>emit('error',msg.op)).finally(()=>busy.delete(msg.op))
}
closing=true
await history
for(const worker of listeners.values())worker.stdin.end()
pair?.kill()
