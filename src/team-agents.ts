import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const agents=['agy','codex','claude']
export const roles=['design','develop','review','verify'] as const
export type Route=Record<typeof roles[number],string>
export const actor=(agent:string)=>agent==='agy'?'antigravity':agent==='claude'?'claude':'codex'

// Discovery and dispatch share an allowlist. Never run shell shims or send a model prompt to probe a CLI.
export function executable(agent:string){
  if(!agents.includes(agent))return
  const home=process.env.MEMPOOL_DISCOVERY_HOME || os.homedir()
  const roots=[path.join(home,'.local/bin'),path.join(home,'.npm-global/bin')]
  if(!process.env.MEMPOOL_DISCOVERY_HOME){
    roots.unshift(...(process.env.PATH??'').split(path.delimiter).filter(path.isAbsolute))
    if(process.platform==='darwin')roots.push('/opt/homebrew/bin','/usr/local/bin','/Applications/Codex.app/Contents/Resources','/Applications/Antigravity.app/Contents/Resources/app/bin')
  }
  for(const root of new Set(roots)){
    const file=path.join(root,agent+(process.platform==='win32'?'.exe':''))
    try {fs.accessSync(file,fs.constants.X_OK);if(fs.statSync(file).isFile())return file}catch{}
  }
}
export function availableAgents(){return agents.filter(a=>!!executable(a))}
export function supportsCycle(r:Route){
  return roles.every(k=>agents.includes(r[k])) && r.develop!=='agy' && r.develop!==r.review && r.develop!==r.verify
}
export function assignment(value:unknown,available?:string[]):Route {
  const {design,develop,review,verify}=(value??{}) as Route
  const route={design,develop,review,verify}
  if(!supportsCycle(route))throw Error('请选用支持的 AI，开发者不能审查或复核自己的改动')
  if(available && roles.some(k=>!available.includes(route[k])))throw Error('请重新扫描，选择本机可执行的 AI')
  return route
}

export function suggestion(available:string[]):Route|undefined{
  const develop=['codex','claude'].find(a=>available.includes(a))
  const others=['claude','agy','codex'].filter(a=>a!==develop && available.includes(a))
  if(!develop||!others.length)return
  return {design:available.includes('agy')?'agy':others[0],develop,review:others[0],verify:others[1]??others[0]}
}
