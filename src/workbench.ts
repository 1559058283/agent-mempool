import {markParallel,type Parallel} from './parallel.js'
import fs from 'node:fs'
import {local,locked,replace,redactLocal} from './store.js'
import {discoverAgents} from './discover-agents.js'
const flag=()=>local('workbench.enabled')
export function enabled(){return fs.existsSync(flag())&&fs.readFileSync(flag(),'utf8')==='on'}
export async function desk(action='status',id?:string){
  if(action==='on'||action==='off')await locked(flag(),()=>replace(flag(),action))
  if(!enabled())return {enabled:false,agents:[],sessions:[],messages:[]}
  if(action==='task'){
    const job=id&&(await import('./team.js')).teamActivity(true).find(row=>row.taskID===id)
    if(!job)throw Error('协作任务有变化，请刷新')
    return {enabled:true,agents:[],sessions:[job],messages:[]}
  }
  if(action!=='scan')return {enabled:true,agents:[],sessions:[],messages:[]}
  const {timeline}=await import('./timeline.js')
  const {items,truncated}=timeline('-',0,Date.now(),true)
  const groups=new Map<number,typeof items>()
  const children=new Set(items.flatMap(i=>i.branch?.map(x=>x.id)??[]))
  for(const item of items){
    if(children.has(item.id)||item.origin===undefined)continue
    const key=item.origin
    const group=groups.get(key)??[]
    group.push(item)
    groups.set(key,group)
  }
  const sessions=[...groups.values()].map(rows=>{
    const {client,session,time}=rows[0]
    const agents=rows.map(r=>({agent:r.handoff,label:r.title,started:r.time,
      at:r.duration==null?undefined:r.time+r.duration,live:r.status==='running'&&r.duration==null,parallel:undefined as Parallel|undefined}))
    markParallel(agents)
    const chat=rows.find(r=>r.kind==='chat')
    // The first part of an event ID identifies the source file, independent of title and scan order.
    const sessionKey=rows[0].id.split('-',1)[0]
    return {client,session,sessionKey,time,summary:chat?.detail||rows[0].title,errors:rows.filter(r=>r.status==='error').length,
      handoffs:rows.filter(r=>r.handoff).length,items:rows.map((r,i)=>agents[i].parallel?{...r,parallel:agents[i].parallel}:r)}
  })
  const agents=(await discoverAgents(sessions.map(s=>s.client))).map(({client,name,connected})=>({client,name,connected}))
  const file=local('agent-messages.json')
  const box=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{sessions:[],messages:[]}
  const name=(id:string)=>redactLocal(box.sessions.find((s:any)=>s.address===id)?.label??'未登记会话')
  const messages=box.messages.filter((m:any)=>Date.now()-m.time<604800000).slice(-40).reverse().map((m:any)=>({
    from:name(m.from),to:name(m.to),time:m.time,text:redactLocal(m.text).slice(0,220),
    state:box.messages.some((r:any)=>r.reply_to===m.id)?'已回复':m.received?'已接收':'待接收'
  }))
  const teams=(await import('./team.js')).teamActivity()
  return {enabled:true,agents,sessions:[...teams,...sessions].sort((a,b)=>b.time-a.time),messages,truncated}
}
