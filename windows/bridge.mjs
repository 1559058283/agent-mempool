// One JSON line per command. Never send a connecting code in process arguments.
import {createInterface} from 'node:readline'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {antigravityQuota} from '../dist/antigravity-quota.js'
import {peerTools,sendFile,colleague} from '../dist/colleagues.js'
import {usage} from '../dist/usage.js'
import {redact} from '../dist/store.js'
const emit=(kind,data)=>console.log(JSON.stringify({kind,data}))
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
  if(op==='tasks'){
    const {deskTasks}=await import('../dist/desk-tasks.js')
    const args=text?JSON.parse(text):{}
    emit(op,await deskTasks([args.action??'list',args.id,args.revision],args.title??''))
  }else if(op==='tasktrace'){
    const result=await (await import('../dist/workbench.js')).desk('task',id)
    if(!result.sessions.length)throw Error('任务不可用')
    emit(op,result.sessions[0])
  }else if(op==='desk'){
    const {desk}=await import('../dist/workbench.js')
    if(text==='on')await desk('on')
    emit(op,await desk(text==='off'?'off':'scan'))
  } else if(['links','suggest','add','notes','detail','save','scan','archive'].includes(op)){
    const {library}=await import('./library.mjs')
    emit(op,await library(op,id,text))
  } else if(op==='update'){
    const res=await fetch('https://raw.githubusercontent.com/1559058283/agent-mempool/main/windows/version.txt',{signal:AbortSignal.timeout(8000)})
    const version=(await res.text()).trim()
    if(!res.ok||!/^\d+\.\d+\.\d+$/.test(version))throw Error()
    emit(op,version)
  } else if(op==='history'){
    const {searchHistory}=await import('../dist/search-history.js')
    emit(op,await searchHistory(id,text))
  } else if(op==='meter'){
    const {codex_quota,claude_quota,today_usage,compact}=await usage()
    emit(op,{codex:codex_quota?.windows??[],tokens:today_usage.codex.total_tokens,
      claude:claude_quota?.windows??[],claudeTokens:today_usage.claude?.total_tokens??0,
      tasks:(compact?.tasks??[]).slice(0,5).map(({client,title,percent})=>({client,title,percent}))})
  } else if(op==='quota') emit(op,await antigravityQuota())
  else if(op==='list'){
    const rows=JSON.parse(await colleague('list','')).filter(r=>!r.expired)
    rows.forEach(listen)
    emit(op,rows.map(({id,label,canAsk,canSend,outgoing,history})=>({id,label,canAsk,canSend,outgoing,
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
const busy=new Set()
for await(const line of createInterface({input:process.stdin})){
  let msg
  try {msg=JSON.parse(line)} catch {continue}
  if(!msg)continue
  if(msg.op==='engines'){handle(msg).catch(()=>emit('error',msg.op));continue}
  if(busy.has(msg.op))continue
  busy.add(msg.op)
  handle(msg).catch(()=>emit('error',msg.op)).finally(()=>busy.delete(msg.op))
}
closing=true
for(const worker of listeners.values())worker.stdin.end()
pair?.kill()
