import fs from 'node:fs'
import path from 'node:path'
import {localSettings,home,redact} from './store.js'

export async function xerjScores(query:string,paths:string[],top:number) {
  if(!query.trim() || !paths.length || process.env.MEMPOOL_LOCAL_SEARCH_ONLY==='1') return
  const options=localSettings().search ?? {}
  try {
    const base=new URL(options.xerj_url ?? 'http://127.0.0.1:9200')
    const es=base.port==='9200' && base.hostname==='127.0.0.1'
    if(!['http:','https:'].includes(base.protocol) || base.username || base.password) return
    const key=process.env.XERJ_API_KEY
    const headers:Record<string,string>={'content-type':'application/json'}
    if(key) headers.authorization='ApiKey '+key
    const probe=await fetch(new URL(es?'/_facts':'/v1/health',base),{headers,signal:AbortSignal.timeout(500),redirect:'error'})
    await probe.body?.cancel()
    if(!probe.ok) return
    let succeeded=0
    async function retrieve(index:string) {
      try {
        const response=await fetch(new URL(es?'/'+encodeURIComponent(index)+'/_search':'/v1/indices/'+encodeURIComponent(index)+'/search',base),{
          method:'POST',headers,signal:AbortSignal.timeout(1500),redirect:'error',
          body:JSON.stringify({query:{bool:{should:[{match:{body:redact(query)}},{match_phrase:{body:{query:redact(query),boost:2}}}],minimum_should_match:1}},size:Math.min(100,top*8),_source:['ax_path','path']})
        })
        if(!response.ok) {await response.body?.cancel();return []}
        const result=await response.json()
        const hits=result?.hits?.hits ?? result?.hits
        if(!Array.isArray(hits)) return []
        succeeded++
        return hits
      } catch {return []}
    }
    const groups=await Promise.all([
      retrieve(options.xerj_index ?? (es?'mempool-docs':'mempool-txt-prose')),
      ...(paths.some(file=>file.startsWith('archive/'))?[retrieve(options.xerj_cold_index ?? (es?'mempool-cold-*':'mempool-cold-txt-prose'))]:[])
    ])
    if(succeeded!==groups.length) return
    const names=new Map<string,string|null>()
    for(const file of paths) {
      // Autoindex may return paths relative to the selected root.
      for(const name of [file,path.join(home,file),file.split('/').slice(1).join('/')]) {
        names.set(name,names.has(name)&&names.get(name)!==file?null:file)
      }
    }
    const scores=new Map<string,number>()
    for(const [i,hits] of groups.entries()) for(const hit of hits) {
      const source=hit?._source ?? hit?.fields ?? hit
      const file=names.get(source?.ax_path ?? source?.path)
      const score=hit?._score ?? hit?.score
      if(file && file.startsWith(i===0?'projects/':'archive/') && typeof score==='number' && Number.isFinite(score)) scores.set(file,Math.max(scores.get(file) ?? -Infinity,score))
    }
    return scores
  } catch { /* optional index; local BM25 is always available */ }
}
export function xerjConfig(workspace=process.cwd()) {
  const root=fs.realpathSync(workspace)
  const cfg=localSettings()
  const allowed=cfg.repo_whitelist
  if(allowed!==undefined && (!Array.isArray(allowed)||allowed.some(x=>typeof x!=='string'))) throw Error('repo_whitelist 须为字符串列表')
  const contains=(dir:string)=>Boolean(fs.lstatSync(path.join(dir,'.git'),{throwIfNoEntry:false}))
  const excludes=['target/','node_modules/','.git/','dist/','.DS_Store']
  const candidates=[...(contains(root)?[root]:[]),...fs.readdirSync(root,{withFileTypes:true})
    .filter(e=>e.isDirectory() && !e.name.startsWith('.') && !excludes.includes(e.name+'/')).map(e=>path.join(root,e.name))]
  const repos=candidates.filter(dir=>contains(dir) && (!allowed || allowed.includes(path.basename(dir))))
  const esUrl=cfg.search?.xerj_es_url ?? 'http://127.0.0.1:9200'
  const plan=(dir:string,prefix:string)=>({root:dir,args:['autoindex',dir,'--url',esUrl,'--prefix',prefix]})
  return JSON.stringify({memory_home:home, exclude:excludes,
    sources:[plan(path.join(home,'projects'),'mempool'),plan(path.join(home,'archive'),'mempool-cold'),
      ...repos.map((dir,i)=>plan(dir,'mempool-code-'+(i+1)))],
    xerjignore:excludes.join('\n')+'\n'},null,2)
}
