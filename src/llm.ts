import {AsyncLocalStorage} from 'node:async_hooks'
import {setTimeout} from 'node:timers/promises'
import {config} from './store.js'

export function newUsage() {
  return {calls:0,reported:0,prompt_tokens:0,completion_tokens:0,prompt_cache_hit_tokens:0,cache_reported:0}
}
export const usageScope=new AsyncLocalStorage<ReturnType<typeof newUsage>>()
export function usageLine(usage:ReturnType<typeof newUsage>) {
  return `[LLM] ${usage.calls} 次请求（${usage.reported} 次返回用量），输入 ${usage.prompt_tokens}，输出 ${usage.completion_tokens}，缓存命中 ${usage.cache_reported?usage.prompt_cache_hit_tokens:'未上报'} tokens`
}
export async function complete(system:string,input:string,signal?:AbortSignal,maxTokens?:number,only?:{base_url:string,model:string,api_key:string}) {
  if(process.env.MEMPOOL_ENABLE_LLM!=='1')throw Error('模型插件未开启。请先检查服务地址和数据范围，再手动启用。')
  const llm=only?{providers:[only]}:config().llm
  if (!Array.isArray(llm?.providers) || !llm.providers.length) throw Error('请在 config.yaml 配置 llm.providers')
  const timeout=llm.timeout_ms ?? 30000
  if(!Number.isSafeInteger(timeout) || timeout<1 || timeout>120000) throw Error('llm.timeout_ms 须为 1–120000')
  function expand(value:unknown) {
    return typeof value==='string'?value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g,(_,name)=>process.env[name] || ''):''
  }
  const rounds=only?1:llm.providers.length===1?3:1
  let reason='配置缺少可用地址、模型或凭据'
  for(let round=0;round<rounds;round++) {
    if(round>0) await setTimeout(2000*round,undefined,{signal})
    for(const provider of llm.providers) {
      signal?.throwIfAborted()
      const model=expand(provider?.model),apiKey=expand(provider?.api_key)
      let endpoint:URL
      try {endpoint=new URL(expand(provider?.base_url))} catch {continue}
      if(!model || !apiKey || endpoint.username || endpoint.password || !['http:','https:'].includes(endpoint.protocol)) continue
      endpoint.pathname=endpoint.pathname.replace(/\/$/,'').replace(/(?:\/chat\/completions)?$/,'/chat/completions')
      const usage=usageScope.getStore()
      const deadline=AbortSignal.timeout(timeout)
      if(usage) usage.calls++
      let data
      try {
        const response=await fetch(endpoint,{method:'POST',redirect:'error',signal:signal?AbortSignal.any([signal,deadline]):deadline,
          headers:{authorization:'Bearer '+apiKey,'content-type':'application/json'},
          body:JSON.stringify({model,temperature:.1,...(maxTokens?{max_tokens:maxTokens}:{}),
            ...(maxTokens&&/^deepseek-(?:v4-)?(?:flash|pro)(?:-|$)/i.test(model)?{thinking:{type:'disabled'}}:{}),messages:[{role:'system',content:system},{role:'user',content:input}]})})
        if(!response.ok) {
          await response.body?.cancel().catch(()=>{})
          reason='HTTP '+response.status
          console.error('[LLM] '+reason)
          if(response.status!==429 && response.status<500) throw Error('模型请求失败（'+reason+'）')
          continue
        }
        data=await response.json()
      } catch(e) {
        signal?.throwIfAborted()
        if(e instanceof Error && e.message.startsWith('模型请求失败')) throw e
        if(e instanceof SyntaxError) throw Error('模型响应不是有效 JSON')
        reason=deadline.aborted?'超时（'+timeout+' ms）':'连接或响应读取失败'
        console.error('[LLM] '+reason)
        continue
      }
      const stats=data?.usage
      const valid=(value:unknown):value is number=>Number.isSafeInteger(value) && Number(value)>=0
      if(usage && valid(stats?.prompt_tokens) && valid(stats?.completion_tokens)) {
        usage.reported++
        usage.prompt_tokens+=stats.prompt_tokens
        usage.completion_tokens+=stats.completion_tokens
      }
      const cached=stats?.prompt_cache_hit_tokens ?? stats?.prompt_tokens_details?.cached_tokens
      if(usage && valid(cached)) {usage.cache_reported++;usage.prompt_cache_hit_tokens+=cached}
      const content=data?.choices?.[0]?.message?.content
      if(typeof content==='string' && content.trim()) return content.replaceAll(apiKey,'[REDACTED]').trim()
      throw Error(data?.choices?.[0]?.finish_reason==='length'?'模型用尽输出额度，正文为空':'模型响应缺少文本')
    }
  }
  throw Error('没有可用的模型渠道（'+reason+'）')
}
