import {retrieve,searchEngines} from './registry.js'
import {localSettings} from '../store.js'

// A probe must never run a user-defined command or send a document to a remote service.
export async function diagnosis(){
  const options=localSettings().search??{}
  const only=process.env.MEMPOOL_LOCAL_SEARCH_ONLY==='1'
  const docs=[{path:'sample.md',title:'probe',lines:['Echo7281'],words:['echo7281']}]
  const checks=[]
  for(const name of searchEngines()){
    if(name==='auto') continue
    if(only&&name!=='local-bm25'){checks.push({name,state:'disabled'});continue}
    if(name==='xerj'){
      try{
        const base=new URL(options.xerj_url??'http://127.0.0.1:9200')
        if(base.hostname!=='127.0.0.1'||base.protocol!=='http:'||base.username||base.password){
          checks.push({name,state:'not-probed'});continue
        }
        const res=await fetch(new URL(base.port==='9200'?'/_facts':'/v1/health',base),{redirect:'error',signal:AbortSignal.timeout(1500)})
        await res.body?.cancel()
        checks.push({name,state:res.ok?'reachable':'http-error',status:res.status})
      }catch{checks.push({name,state:'unreachable'})}
    }else if(['local-bm25','minisearch','fts5','sag2'].includes(name)){
      const start=performance.now()
      try{
        const report=await retrieve(docs,'Echo7281',1,name,true)
        checks.push({name,state:report.scores.has(0)?'passed':'miss',ms:Math.round(performance.now()-start)})
      }catch{checks.push({name,state:'failed'})}
    }else checks.push({name,state:'not-probed'})
  }
  return checks
}
