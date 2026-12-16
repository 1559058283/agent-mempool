import {spawn} from 'node:child_process'
import {homedir} from 'node:os'

// Reuse only trusted local Python imports in one sequential MCP connection.
// No client-provided command or cloud credentials. The adapter syncs its index per request.
export function pythonWorker(command:string[],idle=30000){
  const child=spawn(command[0],[...command.slice(1),'--lines'],{
    cwd:homedir(),env:{HOME:homedir(),PATH:'/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin',LANG:'en_US.UTF-8'},
    stdio:['pipe','pipe','ignore']
  })
  let timer:NodeJS.Timeout|undefined,closed=false,response=''
  let pending:{resolve:(rows:unknown)=>void,reject:(reason:Error)=>void}|undefined
  function close(){
    if(closed)return
    closed=true
    clearTimeout(timer)
    pending?.reject(Error('SAG2 进程不可用'))
    pending=undefined
    child.stdin.end()
    if(child.exitCode===null)child.kill('SIGKILL')
  }
  child.on('error',close).on('exit',close)
  child.stdin.on('error',close)
  child.stdout.setEncoding('utf8').on('error',close).on('data',(chunk:string)=>{
    response+=chunk
    if(!pending||response.length>1048576)return close()
    if(!response.endsWith('\n'))return
    try{
      const result=JSON.parse(response)
      if(!Array.isArray(result))return close()
      pending.resolve(result)
      pending=undefined
      response=''
      clearTimeout(timer)
      timer=setTimeout(close,idle)
    }catch{close()}
  })
  return {close,get closed(){return closed},request(payload:string){
    return new Promise<unknown>((resolve,reject)=>{
      if(closed||pending) return reject(Error('SAG2 进程繁忙'))
      clearTimeout(timer)
      pending={resolve,reject}
      timer=setTimeout(close,30000)
      child.stdin.write(payload+'\n')
    })
  }}
}
