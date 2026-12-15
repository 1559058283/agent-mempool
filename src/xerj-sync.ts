import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {home,local,locked} from './store.js'
import os from 'node:os'

type Tier='projects'|'archive'
const valid=(tier:string|undefined):tier is Tier=>tier==='projects'||tier==='archive'
const run=promisify(execFile)
const testPort=process.env.NODE_TEST_CONTEXT && process.env.MEMPOOL_XERJ_TEST_PORT
const endpoint='http://127.0.0.1:'+(testPort && /^\d{1,5}$/.test(testPort)?testPort:'9200')
const enabled=()=>process.env.MEMPOOL_XERJ_SYNC==='1'

export function scheduleXerj(tier:Tier) {
  if(!enabled()) return
  try {
    const state=local('xerj-state')
    fs.mkdirSync(state,{recursive:true,mode:0o700})
    const pending=local('xerj-state',tier+'.pending')
    try {fs.writeFileSync(pending,'',{flag:'wx',mode:0o600})}
    catch(error) {if((error as NodeJS.ErrnoException).code!=='EEXIST') throw error}
    const worker=spawn(process.execPath,[fileURLToPath(import.meta.url),tier],{detached:true,stdio:'ignore'})
    worker.on('error',()=>{fs.rmSync(pending,{force:true})})
    worker.unref()
  } catch { /* optional local sync */ }
}

async function sync(tier:Tier) {
  const state=local('xerj-state',tier+'-journal')
  fs.mkdirSync(state,{recursive:true,mode:0o700})
  const pending=local('xerj-state',tier+'.pending')
  try {
    await locked(local('xerj-state',tier),async()=>{
      for(let pass=0;pass<2 && fs.existsSync(pending);pass++) {
        fs.rmSync(pending,{force:true})
        const response=await fetch(endpoint+'/_facts',{signal:AbortSignal.timeout(500),redirect:'error'})
        await response.body?.cancel()
        if(!response.ok) return
        const binary=process.env.MEMPOOL_XERJ_BIN || path.join(os.homedir(),'.local','bin','xerj')
        await run(binary,['autoindex',local(tier),'--url',endpoint,'--prefix',tier==='projects'?'mempool':'mempool-cold',
          '--workers','1','--bulk-timeout-secs','20','--state-dir',state],{
          timeout:60000,killSignal:'SIGKILL',maxBuffer:2*1024*1024,
          env:{...process.env,TMPDIR:state,XERJ_DISABLE_FEEDBACK:'true',XERJ_API_KEY:''}
        })
      }
    })
  } catch {
    // Another worker may already hold the lock. Its next pass handles our marker.
    return
  }
  if(fs.existsSync(pending)) {
    fs.rmSync(pending,{force:true})
    scheduleXerj(tier)
  }
}
if(process.argv[1]===fileURLToPath(import.meta.url) && valid(process.argv[2]) && enabled()) await sync(process.argv[2])
