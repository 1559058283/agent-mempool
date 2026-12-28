import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {redact} from './store.js'

// A plan sees only the supplied brief. Never open a project or grant tool permissions.
export async function acpPlan(bin:string,prompt:string,timeoutMs=180000) {
  const cwd=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'mem-design-')))
  const child=spawn(bin,['acp','--sandbox','--include-default-customizations=false','--disable-telemetry'],
    {cwd,stdio:['pipe','pipe','ignore'],detached:true})
  const closed=once(child,'close').catch(()=>{})
  const lines=createInterface({input:child.stdout})
  child.stdin.on('error',()=>{})
  let expired=false
  function stop() {
    if(child.pid && child.exitCode===null && !child.signalCode) {
      try { process.kill(-child.pid,'SIGKILL') } catch { child.kill('SIGKILL') }
    }
  }
  const timer=setTimeout(()=>{expired=true;stop()},timeoutMs)
  const send=(message:object)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n')
  let id=0,sessionId='',answer='',model=''
  function request(method:string,params:object) { send({id:++id,method,params}) }
  try {
    request('initialize',{protocolVersion:1,clientCapabilities:{}})
    for await(const line of lines) {
      const msg=JSON.parse(line)
      if(msg.method) {
        if(msg.id!=null) {
          if(msg.method==='session/request_permission') send({id:msg.id,result:{outcome:{outcome:'cancelled'}}})
          else send({id:msg.id,error:{code:-32601,message:'Unsupported client request'}})
        } else if(msg.method==='session/update' && sessionId && msg.params?.sessionId===sessionId && id===4) {
          const u=msg.params.update
          if(u?.sessionUpdate==='agent_message_chunk' && u.content?.type==='text') {
            answer+=u.content.text
            if(answer.length>64000) throw Error('方案超长')
          }
        }
        continue
      }
      if(msg.id!==id) continue
      if(msg.error) throw Error(msg.error.code===-32000?'反重力需要登录':'ACP 请求失败')
      const result=msg.result
      if(id===1) {
        if(result?.protocolVersion!==1) throw Error('ACP 协议版本不兼容')
        request('session/new',{cwd,mcpServers:[]})
      } else if(id===2) {
        sessionId=result?.sessionId
        model=result?.models?.currentModelId ?? ''
        if(!sessionId || !/^gemini[-\w.]+$/i.test(model)) throw Error('请将反重力默认模型设为 Gemini')
        request('session/set_mode',{sessionId,modeId:'plan'})
      } else if(id===3) {
        request('session/prompt',{sessionId,prompt:[{type:'text',text:redact(prompt)}]})
      } else {
        if(result?.stopReason!=='end_turn' || !answer.trim()) throw Error('反重力未完成方案')
        return {plan:redact(answer.trim()),model}
      }
    }
    throw Error(expired?'反重力超时':'ACP 连接已关闭')
  } finally {
    clearTimeout(timer)
    lines.close()
    child.stdin.end()
    if(child.exitCode===null && !child.signalCode) {
      const kill=setTimeout(stop,1000)
      await closed
      clearTimeout(kill)
    }
    fs.rmSync(cwd,{recursive:true,force:true})
  }
}
