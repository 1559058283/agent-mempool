import {execFile} from 'node:child_process'
import {accessSync,constants} from 'node:fs'
import {homedir} from 'node:os'
import {join,win32} from 'node:path'
import {promisify} from 'node:util'

type Window = {minutes:number,remaining:number,resets_at:number|null}
type Bucket = {id:string,name:string,windows:Window[]}

// Only return known group labels and numeric quota fields, never the CLI envelope.
export function antigravityAllowance(input:unknown, now=Date.now()) {
  const command=(input as any)?.command
  const groups=command?.data?.groups
  if(command?.name!=='usage'||!Array.isArray(groups)) return {state:'unsupported'}
  const buckets:Bucket[]=[]
  for(const group of groups) {
    if(typeof group?.name!=='string'||!Array.isArray(group.buckets)) continue
    const id=/\bgemini\b/i.test(group.name)?'gemini':/\bclaude\b.*\bgpt\b/i.test(group.name)?'3p':null
    if(!id||buckets.some(b=>b.id===id)) continue
    const windows:Window[]=[]
    for(const item of group.buckets) {
      const minutes=item?.window==='5h'?300:item?.window==='weekly'?10080:0
      const fraction=item?.remaining_fraction
      if(!minutes||windows.some(w=>w.minutes===minutes)||!Number.isFinite(fraction)||fraction<0||fraction>1) continue
      const reset=item.reset_time==null?null:typeof item.reset_time==='string'?Date.parse(item.reset_time):NaN
      if(reset!==null&&(!Number.isFinite(reset)||reset<=now)) continue
      windows.push({minutes,remaining:fraction*100,resets_at:reset===null?null:reset/1000})
    }
    if(windows.length) buckets.push({id,name:id==='gemini'?'Gemini':'Claude / GPT',windows:windows.sort((a,b)=>a.minutes-b.minutes)})
  }
  return buckets.length?{state:'ready',snapshot:{observed_at:now,buckets}}:{state:'unavailable'}
}

const execFileAsync=promisify(execFile)
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))

export function parseSystemProxy(output:string):Record<string,string> {
  const field=(key:string)=>output.match(new RegExp(`^\\s*${key}\\s*:\\s*(.+)$`,'m'))?.[1]?.trim()
  const env:Record<string,string>={}
  if(field('HTTPSEnable')==='1') {
    const host=field('HTTPSProxy'), port=field('HTTPSPort')
    if(host&&port&&/^\d+$/.test(port)) { const url=`http://${host}:${port}`; env.HTTPS_PROXY=url; env.https_proxy=url }
  }
  if(field('HTTPEnable')==='1') {
    const host=field('HTTPProxy'), port=field('HTTPPort')
    if(host&&port&&/^\d+$/.test(port)) { const url=`http://${host}:${port}`; env.HTTP_PROXY=url; env.http_proxy=url }
  }
  if(field('SOCKSEnable')==='1') {
    const host=field('SOCKSProxy'), port=field('SOCKSPort')
    if(host&&port&&/^\d+$/.test(port)) { const url=`socks5://${host}:${port}`; env.ALL_PROXY=url; env.all_proxy=url }
  }
  return env
}

async function systemProxyEnv(baseEnv:NodeJS.ProcessEnv):Promise<Record<string,string>> {
  const hasProxy=['HTTPS_PROXY','https_proxy','HTTP_PROXY','http_proxy','ALL_PROXY','all_proxy'].some(k=>Boolean(baseEnv[k]))
  if(hasProxy||process.platform!=='darwin') return {}
  try {
    const {stdout}=await execFileAsync('/usr/sbin/scutil',['--proxy'],{timeout:2000,maxBuffer:32*1024})
    return parseSystemProxy(stdout)
  } catch { return {} }
}

export function windowsAgyPaths(home:string,env:NodeJS.ProcessEnv){
  const roots=[win32.join(home,'.local','bin'),win32.join(home,'.antigravity','bin'),
    win32.join(home,'AppData','Local','Programs','Antigravity','bin'),
    ...(env.PATH??'').split(';').filter(s=>/^[a-z]:[\\/]/i.test(s)&&!s.includes('..'))]
  return [...new Set(roots.map(s=>win32.join(s,'agy.exe')))]
}

export async function antigravityQuota() {
  // Finder launches have a minimal PATH. Never resolve an executable from a project.
  const home=homedir()
  const bin=(process.platform==='win32'?windowsAgyPaths(home,process.env):[join(home,'.local/bin/agy'),'/opt/homebrew/bin/agy','/usr/local/bin/agy']).find(file=>{
    try {accessSync(file,constants.X_OK);return true} catch {return false}
  })
  if(!bin) return {state:'missing'}
  const proxyEnv=await systemProxyEnv(process.env)
  const env={...proxyEnv,...process.env,AGY_CLI_DISABLE_AUTO_UPDATE:'true'}
  let lastState:'timeout'|'unknown'='unknown'
  for(let attempt=0;attempt<3;attempt++) {
    if(attempt>0) await sleep(600*attempt)
    try {
      const {stdout}=await execFileAsync(bin,['usage','--json'],{
        cwd:home,env,windowsHide:true,timeout:20000,maxBuffer:128*1024,killSignal:'SIGKILL'
      })
      return antigravityAllowance(JSON.parse(stdout))
    } catch(e:any) {
      const message=String(e.stderr??'')+String(e.stdout??'')
      if(/not logged in|log in|sign in|unauthorized|unauthenticated|not authenticated/i.test(message)) return {state:'login'}
      if(/unknown (command|flag)|flag provided but not defined/i.test(message)||e instanceof SyntaxError) return {state:'unsupported'}
      lastState=e.killed?'timeout':'unknown'
    }
  }
  return {state:lastState}
}
