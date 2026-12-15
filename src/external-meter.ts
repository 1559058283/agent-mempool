import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {local,locked,replace,redact} from './store.js'
import {str,tool,type Plugin} from './mcp-plugin.js'

type Reading={client:string,thread:string,start:number,at:number,output:number,title:string,percent:number}
function load(now:number):Reading[] {
  const file=local('external-meter.json')
  if(!fs.existsSync(file))return []
  const rows:Reading[]=JSON.parse(fs.readFileSync(file,'utf8'))
  return rows.filter(r=>['muse','grok'].includes(r.client)&&/^[0-9a-f]{32}$/.test(r.thread)
    &&Number.isSafeInteger(r.output)&&r.output>=0&&Number.isInteger(r.percent)&&r.percent>=0&&r.percent<=100
    &&r.start<=r.at&&now>=r.at&&now-r.at<=(r.percent===100?1800000:300000))
    .map(r=>({...r,title:redact(r.title).slice(0,80)}))
}
export function readings(now:number){
  try {return load(now)} catch {return []}
}
export function meter(client:string):Plugin {
  if(!['grok','muse'].includes(client)) throw Error('未知进度来源')
  return {tools:[tool('report_progress','任务开始、阶段变化和完成时调用，单个任务保持同一 task_id，完成填 100。仅在有实测累计输出时传 output_tokens。',{
    task_id:str,title:str,percent:{type:'integer',minimum:0,maximum:100},
    output_tokens:{type:'integer',minimum:0,maximum:100000000}
  },['task_id','percent'])],invoke:async(_,a)=>{
    if(a.task_id.length>256||(a.title?.length??0)>500)throw Error('进度字段过长')
    const file=local('external-meter.json')
    const thread=createHash('sha256').update(client+'\0'+a.task_id).digest('hex').slice(0,32)
    return locked(file,()=>{
      const at=Date.now(),rows=load(at)
      const old=rows.find(r=>r.thread===thread)
      if(old?.percent===100)return '已完成，请为新任务分配新 ID'
      const row:Reading={client,thread,at,start:old?.start??at,percent:a.percent,output:a.output_tokens??old?.output??0,
        title:redact(a.title??old?.title??client).split(/[\r\n]/)[0].slice(0,80)}
      replace(file,JSON.stringify([row,...rows.filter(r=>r.thread!==thread)].slice(0,100)))
      return '已记录'
    })
  }}
}
export function grokDesktop(){
  try {
    const file=join(homedir(),'Library/Application Support/Grok Bot/desktop-status.json')
    if(!fs.lstatSync(file).isFile())return 'unknown'
    const {signedIn,pid}=JSON.parse(fs.readFileSync(file,'utf8'))
    if(!Number.isSafeInteger(pid)||pid<=0)return 'unknown'
    process.kill(pid,0)
    return signedIn===true?'online':signedIn===false?'login':'unknown'
  } catch {return 'unknown'}
}
