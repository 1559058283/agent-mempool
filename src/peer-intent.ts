import {terms} from './evidence.js'
import {redact} from './store.js'

// Only transcript-independent labels from the remote catalog can leave this device.
export function matchBackendTitle(topic:string,titles:string[]){
  const keys=new Set(terms(redact(topic)).filter(k=>k.length>1&&!/^\d+$/.test(k)))
  return titles.map(title=>({title,score:[...new Set(terms(title))].reduce((s,k)=>s+(keys.has(k)?k.length:0),0)}))
    .filter(r=>r.score>0).sort((a,b)=>b.score-a.score)[0]?.title
}

// Audit only words from the matching titles. Never persist a raw question.
export function auditLabel(q:string,hits:string[]){
  if(!q)return '浏览目录'
  const keys=new Set(terms(redact(q)))
  const words=hits.flatMap(t=>terms(t)).filter(k=>keys.has(k)&&k.length>1&&k.length<=24&&!/\d{5}|secret|token|password|cookie|bearer|redacted/i.test(k))
  return [...new Set(words)].slice(0,6).join(' · ') || '关键词查询'
}
