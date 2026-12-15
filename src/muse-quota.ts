import {execFile} from 'node:child_process'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {existsSync} from 'node:fs'
import {promisify} from 'node:util'

// Only serialize numeric allowance fields. CLI failures may contain account data.
export function museAllowance(input:unknown, now=Date.now()) {
  const root=input as any
  const allowance=root?.allowance ?? root?.usage?.allowance ?? root
  const stamp=allowance?.as_of_ms ?? now
  if(!Number.isFinite(stamp)||stamp>now+60_000||stamp<now-900_000) return {state:'stale'}
  const windows=([['window',0],['weekly',10080]] as const).flatMap(([key,minutes])=>{
    const period=allowance?.[key], used=period?.used_percent, reset=period?.resets_at_ms
    if(!Number.isFinite(used)||used<0||used>100) return []
    if(reset!=null && (!Number.isFinite(reset)||reset<=now||reset>now+32*86400_000)) return []
    return [{minutes,remaining:100-used,resets_at:reset==null?null:reset/1000}]
  })
  if(!windows.length) return {state:root?.reason==='no_allowance'?'unavailable':'unknown'}
  return {state:'ready',snapshot:{observed_at:stamp,windows}}
}

export async function museQuota() {
  const bin=[join(homedir(),'.local/bin/muse'),'/opt/homebrew/bin/muse','/usr/local/bin/muse'].find(p=>existsSync(p))
  if(!bin) return {state:'missing'}
  try {
    const {stdout}=await promisify(execFile)(bin,['usage','--json'],{cwd:homedir(),timeout:8000,maxBuffer:65536,killSignal:'SIGKILL'})
    return museAllowance(JSON.parse(stdout))
  } catch(e:any) {
    const msg=String(e.stderr??'')+String(e.stdout??'')
    if(/not logged in|muse login|sign in|unauthorized|unauthenticated/i.test(msg)) return {state:'login'}
    if(/not available in your region/i.test(msg)) return {state:'region'}
    return {state:e.killed?'timeout':'unknown'}
  }
}
