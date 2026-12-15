import {terms} from '../evidence.js'

export function rank<T extends {words:string[]}>(docs:T[],q:string) {
  const average=docs.reduce((n,d)=>n+d.words.length,0)/docs.length || 1
  const query=[...new Set(terms(q))]
  const scored=docs.map(doc=>({doc,score:0}))
  for(const term of query) {
    const counts=docs.map(d=>d.words.filter(w=>w===term).length)
    const df=counts.filter(Boolean).length
    const idf=Math.log(1+(docs.length-df+0.5)/(df+0.5))
    scored.forEach((d,i)=>{
      const n=counts[i]
      d.score+=idf*n*2.2/(n+1.2*(0.25+0.75*d.doc.words.length/average))
    })
  }
  return scored.filter(d=>d.score>0).sort((a,b)=>b.score-a.score)
}
