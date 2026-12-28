import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {home,local,locked,replace} from './store.js'
import {builtinNames,clientId,entries,forbidden,localRegistry,readSafe,registry,registryState,resolveSource,safePath,userHome,type Fingerprint} from './agent-registry.js'
export {clientId}
export const agentLabel=(id:string)=>builtinNames[id] ?? id

// Only object keys are decoded. Values (including embedded provider credentials) are skipped.
function mcpKey(file:string,projects:string[],provider:boolean,raw=readSafe(file,8*1024*1024)) {
  if(!raw) return false
  if(file.endsWith('.toml')) {
    const block=raw.match(/^\s*\[mcp_servers\.(?:"agent-mempool"|agent-mempool)\][^\n]*\n([^]*?)(?=^\s*\[|(?![^]))/m)
    return !!block&&!/^\s*enabled\s*=\s*false\b/m.test(block[1])
  }
  if(/\.ya?ml$/.test(file)) {
    let parent=-1
    for(const line of raw.split('\n')) {
      const key=/^(\s*)["']?([\w-]+)["']?\s*:/.exec(line)
      if(!key) continue
      if(key[1].length<=parent) parent=-1
      if(parent>=0 && key[2]==='agent-mempool') return true
      if(['mcpServers','mcp_servers'].includes(key[2]) && !key[1]) {
        if(!provider) return true
        parent=0
      }
    }
    return false
  }
  const stack:string[]=[]
  let key='',pending=false,depth=-1,disabled=false
  for(const token of raw.matchAll(/"(?:\\.|[^"\\])*"(\s*:)?|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[{}[\]]/g)) {
    const v=token[0]
    if(token[1]) {
      try {key=JSON.parse(v.slice(0,-token[1].length))} catch {return false}
      const root=stack.slice(1).join('|')
      if(!provider&&['mcp_servers','mcpServers'].includes(key)) return true
      if(depth===stack.length && ((key==='disabled'&&/^\s*true\b/.test(raw.slice(token.index!+v.length,token.index!+v.length+32))) ||
        (key==='enabled'&&/^\s*false\b/.test(raw.slice(token.index!+v.length,token.index!+v.length+32))))) disabled=true
      pending=provider&&key==='agent-mempool'&&(['mcpServers','mcp_servers','mcp','servers','mcp|servers','context_servers'].includes(root)||
        projects.some(p=>root==='projects|'+p+'|mcpServers'))
    } else if(v==='{'||v==='[') {
      stack.push(key);key=''
      if(pending&&v==='{') {depth=stack.length;disabled=false}
      pending=false
    } else if(v==='}'||v===']') {
      if(stack.length===depth) {if(!disabled) return true;depth=-1}
      stack.pop();key='';pending=false
    } else if(!v.startsWith('/')) pending=false
  }
  return false
}
async function registered(file:string,projects:string[]) {
  if(!safePath(file)) return false
  const handle=await fs.promises.open(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK).catch(()=>undefined)
  if(!handle) return false
  try {
    const st=await handle.stat()
    if(!st.isFile()||st.nlink!==1||st.size>8*1024*1024) return false
    const data=Buffer.alloc(st.size)
    const {bytesRead}=await handle.read(data)
    return mcpKey(file,projects,true,data.subarray(0,bytesRead).toString('utf8'))
  } catch {return false} finally {await handle.close()}
}
const chatDirs=['sessions','chats','conversations','threads']
const configNames=['mcp.json','mcp_config.json','settings.json','config.json','config.yaml','config.yml']
const sampleChat=(file:string)=>{
  const sample=readSafe(file,8192,true).split(/\r?\n/,5).join('\n')
  return /"messages"\s*:\s*\[|"role"\s*:\s*"(user|assistant)"/.test(sample)
}
function unknownRules(known:Fingerprint[]) {
  const base=userHome()
  const skip=new Set([home,...known.flatMap(r=>r.dataDirs.map(resolveSource))])
  const result:Fingerprint[]=[]
  const ids=new Set([...known.map(r=>r.id),...registryState().ignored])
  for(const parent of ['', '.config','.local/share']) for(const e of entries(path.join(base,parent))) {
    if(!e.isDirectory()||(!parent&&!e.name.startsWith('.'))||['.config','.local','.agents','.agent-mempool','.agent-mempool-community','.gemini','.claude-vanish','.codex','Library'].includes(e.name)) continue
    const rel=path.join(parent,e.name), dir=path.join(base,rel)
    const id=e.name.replace(/^\./,'').toLowerCase()
    if(!clientId.test(id)||ids.has(id)||[...skip].some(p=>p===dir||p.startsWith(dir+'/'))) continue
    const children=entries(dir)
    const dirs=children.filter(c=>c.isDirectory()).map(c=>c.name)
    const files=children.filter(c=>c.isFile()).map(c=>c.name)
    const sessions=dirs.filter(n=>chatDirs.includes(n)).map(n=>path.join(rel,n))
    const memories=dirs.includes('memories')?[path.join(rel,'memories')]:[]
    const configs=files.filter(n=>configNames.includes(n))
    const mcp=configs.some(n=>n.startsWith('mcp')||mcpKey(path.join(dir,n),[],false))
    const persona=dirs.some(n=>['skills','agents'].includes(n))||files.some(n=>['SOUL.md','AGENTS.md'].includes(n))
    const collection=sessions.length+memories.length>0
    // Avoid sampling arbitrary JSON settings, browser profiles, or home-directory data.
    if(!collection&&!mcp&&!persona) continue
    const direct=files.filter(n=>/\.jsonl?$/i.test(n)&&!configs.includes(n)&&!n.startsWith('.'))
      .filter(n=>sampleChat(path.join(dir,n))).map(n=>path.join(rel,n))
    const content=direct.length>0 || sessions.some(s=>entries(path.join(base,s)).filter(f=>f.isFile()&&/\.jsonl?$/.test(f.name)).slice(0,6).some(f=>sampleChat(path.join(base,s,f.name)))) ||
      memories.some(s=>entries(path.join(base,s)).some(f=>f.isFile()&&f.name.endsWith('.md')&&!!readSafe(path.join(base,s,f.name),256,true).trim()))
    if(Number(collection)+Number(mcp)+Number(persona)+Number(content)<2) continue
    ids.add(id)
    result.push({id,name:id,category:'agent',appNames:[],binaries:[],dataDirs:[rel],sessionSources:[...sessions,...direct],memoryDirs:memories,mcpConfigPaths:configs.map(n=>path.join(rel,n))})
  }
  return result
}
export async function decideCandidate(id:string,action:string) {
  if(!clientId.test(id)||!['add','ignore'].includes(action)) throw Error('请选择有效候选工具')
  const file=localRegistry()
  return locked(file,()=>{
    const state=registryState()
    const rule=unknownRules(registry()).find(r=>r.id===id)
    if(!rule) throw Error('候选工具已变化，请重新扫描')
    if(action==='add') state.agents.push(rule)
    else state.ignored.push(id)
    replace(file,JSON.stringify(state,null,2)+'\n')
    return id
  })
}
export async function discoverAgents(logClients:string[]=[],projects:string[]=[]) {
  const rules=registry(), base=userHome(), isolated=Boolean(process.env.MEMPOOL_DISCOVERY_HOME)
  const appDirs=[path.join(base,'Applications'),...(isolated?[]:['/Applications'])]
  const binDirs=[...new Set([path.join(base,'.local/bin'),path.join(base,'.npm-global/bin'),...(isolated?[]:
    [...(process.env.PATH??'').split(path.delimiter).filter(path.isAbsolute),'/opt/homebrew/bin','/usr/local/bin'])])]
  const ids=async(test:(r:Fingerprint)=>Promise<boolean>)=>new Set((await Promise.all(rules.map(async r=>(await test(r))?r.id:''))).filter(Boolean))
  const any=async<T>(items:T[],pred:(x:T)=>Promise<boolean>)=>(await Promise.all(items.map(pred))).some(Boolean)
  const [apps,bins,dirs,mcp]=await Promise.all([
    Promise.all(appDirs.map(async dir=>(await fs.promises.readdir(dir,{withFileTypes:true}).catch(()=>[])).filter(e=>e.isDirectory()).map(e=>e.name))).then(names=>new Set(names.flat())),
    ids(r=>any(r.binaries.flatMap(n=>binDirs.flatMap(d=>(process.platform==='win32'?['.exe','.cmd','.bat','']:['']).map(ext=>path.join(d,n+ext)))),async f=>{
      if(f.split('/').some(forbidden)) return false
      try {await fs.promises.access(f,fs.constants.X_OK);return (await fs.promises.stat(f)).isFile()} catch {return false}
    })),
    ids(r=>any([...r.dataDirs,...r.mcpConfigPaths].map(resolveSource),async f=>!f.split('/').some(forbidden) &&
      (await fs.promises.lstat(f).catch(()=>undefined))!==undefined && safePath(f))),
    ids(r=>any(r.mcpConfigPaths,p=>registered(resolveSource(p),projects)))
  ])
  const make=(r:Fingerprint,kind:'registered'|'heuristic')=>({client:r.id,name:r.name,category:r.category,kind,connected:kind==='registered'&&mcp.has(r.id)})
  const extra=[...new Set([...logClients,...entries(local('exports')).filter(e=>e.isDirectory()).map(e=>e.name)])]
    .filter(id=>clientId.test(id)&&!rules.some(r=>r.id===id)).map(id=>({client:id,name:id,category:'agent',kind:'registered',connected:mcpKey(resolveSource('.config/'+id+'/mcp.json'),projects,true)}))
  return [...rules.filter(r=>dirs.has(r.id)||bins.has(r.id)||mcp.has(r.id)||r.appNames.some(n=>apps.has(n))||logClients.includes(r.id)).map(r=>make(r,'registered')),
    ...extra,...unknownRules(rules).filter(r=>!extra.some(x=>x.client===r.id)).map(r=>make(r,'heuristic'))]
}
export function callingAgent():string|undefined {
  const flag=process.argv.indexOf('--client')
  const explicit=flag>=0?process.argv[flag+1]:undefined
  if(explicit && clientId.test(explicit)) return explicit
  for(const [name,id] of [['CODEX_THREAD_ID','codex'],['CLAUDE_CODE_ENTRYPOINT','claude'],['OPENCODE','opencode']]) {
    if(process.env[name]) return id
  }
  try {
    const parent=execFileSync('ps',['-p',String(process.ppid),'-o','comm='],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:350}).toLowerCase()
    return Object.keys(builtinNames).find(id=>parent.includes(id))
  } catch {return}
}
