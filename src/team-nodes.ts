import {assignment,type Route} from './team-agents.js'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {local} from './store.js'

export type Nodes={review:'claude'|'antigravity',fixes:number,onFailure:'pause'|'repair'}
export function nodes(value:unknown={review:'claude',fixes:3,onFailure:'pause'}):Nodes {
  const {review,fixes,onFailure}=(value??{}) as Nodes
  if(!['claude','antigravity'].includes(review)||!Number.isInteger(fixes)||fixes<0||fixes>3||
    !['pause','repair'].includes(onFailure)||(!fixes&&onFailure==='repair'))throw Error('请核对审查顺序、修复次数和测试分流')
  return {review,fixes,onFailure}
}
export function reviewOrder(n:Nodes){
  return n.review==='claude'?['claude','antigravity'] as const:['antigravity','claude'] as const
}
export const services=['jira','gitlab','paas'] as const
type Service=typeof services[number]
type Bindings=Record<Service,string>
export const settingsFile=()=>local('team-nodes.json')
export function defaults():Nodes & Bindings & {assignment?:Route} {
  const file=settingsFile()
  const p=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}
  return {...(p.assignment!=null?{assignment:assignment(p.assignment)}:{}),...nodes(p.review===undefined?undefined:p),jira:p.jira??'',gitlab:p.gitlab??'',paas:p.paas??''}
}
// Only names travel through the editor. Authentication stays with each installed Skill.
export function installed(){
  const home=os.homedir(), result=new Set<string>()
  for(const root of [process.env.CODEX_HOME||path.join(home,'.codex'),process.env.CLAUDE_CONFIG_DIR||path.join(home,'.claude'),path.join(home,'.agents'),path.join(home,'.gemini')]){
    const dir=path.join(root,'skills')
    try{
      for(const name of fs.readdirSync(dir)){
        if(/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name)&&fs.statSync(path.join(dir,name,'SKILL.md'),{throwIfNoEntry:false})?.isFile())result.add(name)
      }
    }catch{ /* optional skill directory */ }
  }
  return [...result].sort()
}
export function bindings(p:Bindings){
  const names=installed()
  for(const key of services)if(p[key]!==''&&!names.includes(p[key]))throw Error('请重新选择本机已安装的 Skill')
  return {jira:p.jira,gitlab:p.gitlab,paas:p.paas}
}
export function delivery(stage:string,receipt?:string){
  const purpose={jira:'核对方案和已有工单，用户批准后建单',gitlab:'核对版本与目标分支，用户批准后提交和合并',paas:'先核对合并回执，用户另行批准后才可发测试环境'}
  const config=defaults()
  const keys:Service[]=stage==='branch'?['jira']:stage==='done'&&!receipt?['gitlab','paas']:[]
  return keys.filter(k=>config[k]).map(service=>{
    const skill=config[service],available=installed().includes(skill)
    return {service,skill:available?skill:null,requires:available?purpose[service]:'插件不可用，暂停并检查本机配置'}
  })
}
