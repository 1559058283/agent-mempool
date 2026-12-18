import {execFile} from 'node:child_process'
import {accessSync,constants} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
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

export async function antigravityQuota() {
  // Finder launches have a minimal PATH. Never resolve an executable from a project.
  const home=homedir()
  const bin=[join(home,'.local/bin/agy'),'/opt/homebrew/bin/agy','/usr/local/bin/agy'].find(file=>{
    try {accessSync(file,constants.X_OK);return true} catch {return false}
  })
  if(!bin) return {state:'missing'}
  try {
    const {stdout}=await promisify(execFile)(bin,['usage','--json'],{
      cwd:home,env:{...process.env,AGY_CLI_DISABLE_AUTO_UPDATE:'true'},timeout:30000,maxBuffer:128*1024,killSignal:'SIGKILL'
    })
    return antigravityAllowance(JSON.parse(stdout))
  } catch(e:any) {
    const message=String(e.stderr??'')+String(e.stdout??'')
    if(e.killed) return {state:'timeout'}
    if(/not logged in|log in|sign in|unauthorized|unauthenticated|not authenticated/i.test(message)) return {state:'login'}
    if(/unknown (command|flag)|flag provided but not defined/i.test(message)||e instanceof SyntaxError) return {state:'unsupported'}
    return {state:'unknown'}
  }
}
