import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {local} from './store.js'

export type Fingerprint={
  id:string,name:string,category:'desktop'|'cli'|'agent',appNames:string[],binaries:string[],
  dataDirs:string[],sessionSources:string[],memoryDirs:string[],mcpConfigPaths:string[]
}
export const clientId=/^[a-z][a-z0-9-]{0,39}$/
export const userHome=()=>process.env.MEMPOOL_DISCOVERY_HOME || os.homedir()
export const forbidden=(name:string)=>/secret|token|密码仓|credential|^\.env(?:$|\.)|^\.(?:netrc|pki|password-store|1password|keychains?)$|(?:^|[._-])(?:auth|login|oauth|apikey|api[_-]key|passwd|password|cookies?|keyring)(?:$|[._-])|^(?:\.ssh|\.aws|\.gnupg|\.kube|\.docker|\.trash|\.cache|\.npm|\.git|node_modules|caches)$/i.test(name)
const fields=['appNames','binaries','dataDirs','sessionSources','memoryDirs','mcpConfigPaths'] as const
const builtins:Fingerprint[]=JSON.parse(fs.readFileSync(new URL('../config/agent-registry.json',import.meta.url),'utf8'))
export const builtinNames=Object.fromEntries(builtins.map(r=>[r.id,r.name]))
export const localRegistry=()=>local('agent-registry.local.json')
export function registryState():{agents:Fingerprint[],ignored:string[]} {
  const file=localRegistry()
  if(!fs.existsSync(file)) return {agents:[],ignored:[]}
  const raw=JSON.parse(fs.readFileSync(file,'utf8'))
  const agents=Array.isArray(raw)?raw:raw.agents
  const ignored=Array.isArray(raw)?[]:raw.ignored ?? []
  if(!Array.isArray(agents)||!Array.isArray(ignored)||!ignored.every(id=>typeof id==='string')) throw Error('本机指纹表格式有误')
  for(const r of agents) {
    if(!r || typeof r.id!=='string'||!clientId.test(r.id)||typeof r.name!=='string'||!['desktop','cli','agent'].includes(r.category)) throw Error('工具指纹无效')
    for(const k of fields) {
      r[k] ??= []
      if(!Array.isArray(r[k])||!r[k].every((s:unknown)=>typeof s==='string'&&s.length>0&&
        !path.isAbsolute(s)&&s.replace(/^~\//,'').split('/').every(p=>p!=='.'&&p!=='..'&&p!==''&&!forbidden(p))&&
        (!['appNames','binaries'].includes(k)||!s.includes('/')))) throw Error('工具指纹路径无效')
    }
  }
  return {agents,ignored}
}
export function registry() {
  const seen=new Set<string>()
  return [...builtins,...registryState().agents].filter(r=>!seen.has(r.id)&&!!seen.add(r.id))
}
export function resolveSource(relative:string) {
  const rel=relative.replace(/^~\//,'')
  const redirects:Record<string,string|undefined>={'.codex':process.env.CODEX_HOME,'.claude':process.env.CLAUDE_HOME,
    '.gemini/antigravity':process.env.ANTIGRAVITY_HOME,'.local/share/opencode':process.env.OPENCODE_DATA_HOME,
    '.config/opencode':process.env.OPENCODE_CONFIG_DIR,'.dsh':process.env.DSH_HOME}
  for(const [prefix,dir] of Object.entries(redirects)) if(dir&&(rel===prefix||rel.startsWith(prefix+'/'))) return path.join(dir,rel.slice(prefix.length))
  return path.join(userHome(),rel)
}
export function safePath(file:string) {
  const absolute=path.resolve(file)
  if(absolute.split(path.sep).some(forbidden)) return false
  try {
    // macOS exposes its temporary folders through the system /var and /tmp aliases.
    const expected=process.platform==='darwin'?absolute.replace(/^\/(tmp|var)(?=\/)/,'/private/$1'):absolute
    const real=fs.realpathSync.native(absolute)
    // Win32 resolves drive letters and profile components with canonical casing.
    if(process.platform==='win32' && real!==expected){
      if(real.toLowerCase()!==expected.toLowerCase())return false
      for(let dir=absolute;dir!==path.dirname(dir);dir=path.dirname(dir)){
        if(fs.lstatSync(dir).isSymbolicLink())return false
      }
    }else if(real!==expected)return false
    return true
  } catch {return false}
}
export function entries(dir:string) {
  try {return safePath(dir)?fs.readdirSync(dir,{withFileTypes:true}).filter(e=>!e.isSymbolicLink()&&!forbidden(e.name)):[]} catch {return []}
}
export function readSafe(file:string,limit:number,partial=false) {
  if(!safePath(file)) return ''
  let fd:number|undefined
  try {
    fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK)
    const st=fs.fstatSync(fd)
    if(!st.isFile()||st.nlink!==1||(!partial&&st.size>limit)) return ''
    const buf=Buffer.alloc(Math.min(st.size,limit))
    return buf.subarray(0,fs.readSync(fd,buf)).toString('utf8')
  } catch {return ''} finally {if(fd!==undefined) fs.closeSync(fd)}
}
