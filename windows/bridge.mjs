// One JSON line per command. Never send a connecting code in process arguments.
import {createInterface} from 'node:readline'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {antigravityQuota} from '../dist/antigravity-quota.js'
import {peerTools} from '../dist/colleagues.js'
import {usage} from '../dist/usage.js'
import {redact} from '../dist/store.js'
const emit=(kind,data)=>console.log(JSON.stringify({kind,data}))
const peers=peerTools()
let pair
async function handle({op,id,text}) {
  if(op==='meter'){
    const {codex_quota,today_usage}=await usage()
    emit(op,{codex:codex_quota?.windows??[],tokens:today_usage.codex.total_tokens})
  } else if(op==='quota') emit(op,await antigravityQuota())
  else if(op==='list')emit(op,await peers.invoke('memory_peers',{}))
  else if(op==='ask')emit(op,redact(await peers.invoke('memory_ask_peer',{peer_id:id,question:text})))
  else if(op==='connect'){
    if(pair||!/^mp[23]:[\d.]+:\d{4,5}:[\w-]{43}$/.test(text))throw Error()
    const p=pair=spawn(process.execPath,[fileURLToPath(new URL('../dist/cli.js',import.meta.url)),'peer','connect','--target-repo','Mac 同事'],{windowsHide:true,stdio:['pipe','pipe','ignore']})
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
  if(!msg||busy.has(msg.op))continue
  busy.add(msg.op)
  handle(msg).catch(()=>emit('error',msg.op)).finally(()=>busy.delete(msg.op))
}
pair?.kill()
