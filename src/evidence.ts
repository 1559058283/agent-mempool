// Empty lines preserve the coordinates used by memory_read, including discarded instructions.
import {redact} from './store.js'

export function cleanLines(raw:string, preserveLayout=false) {
  const lines=redact(raw).split(/\r?\n/)
  const front=!preserveLayout && lines[0]==='---'?lines.indexOf('---',1):-1
  const role=/^\s*(?:用户|助手|user|assistant)\s*[:：]\s*/i
  const blocks:string[]=[]
  let boilerplate=false
  return lines.map((line,i)=>{
    if(i<=front) return ''
    let visible='',last=0
    for(const tag of line.matchAll(/<(\/?)(environment_context|instructions|system-reminder|codex_internal_context)\b[^>]*>/gi)) {
      if(!blocks.length) visible+=line.slice(last,tag.index)
      if(!tag[1]) blocks.push(tag[2].toLowerCase())
      else if(blocks.at(-1)===tag[2].toLowerCase()) {blocks.pop();if(!blocks.length) boilerplate=false}
      last=tag.index+tag[0].length
    }
    if(!blocks.length) visible+=line.slice(last)
    const content=visible.replace(role,'').trim()
    if(/^(?:#\s*AGENTS\.md\b|Side conversation boundary\b)/i.test(content)) {boilerplate=true;return ''}
    if(role.test(visible) && content || /^## My request\b/i.test(content)) boilerplate=false
    return boilerplate || !content?'':preserveLayout?visible:visible.trim()
  })
}
export function cleanText(text:string) {return cleanLines(text).join('\n').replace(/\n{3,}/g,'\n\n').trim()}

export function terms(text:string):string[] {
  const result:string[]=[]
  for(const [word] of text.matchAll(/[\p{Script=Han}]+|[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*/gu)) {
    if(/\p{Script=Han}/u.test(word)) {
      if(word.length===1) result.push(word)
      else for(let i=1;i<word.length;i++) result.push(word.slice(i-1,i+1))
    } else {
      const lower=word.toLowerCase()
      result.push(lower)
      const pieces=word.replace(/([a-z0-9])([A-Z])/g,'$1 $2').toLowerCase().split(/[._ ]+/)
      if(pieces.length>1) result.push(...new Set([...lower.split('.'),...pieces].filter(s=>s && s!==lower)))
    }
  }
  return result
}

export function codeSymbols(query:string) {
  return [...new Set((query.match(/[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*/g)??[])
    .filter(s=>/[._]|[a-z][A-Z]|^[A-Z]+\d|^\d{6,}$/.test(s)).map(s=>s.toLowerCase()))]
}

export function snippet(lines:string[],query:string,offset=0) {
  if(lines.some(s=>/Side conversation boundary|#\s*AGENTS\.md\b|<\/?(?:instructions|environment_context|system-reminder|codex_internal_context)\b/i.test(s))) lines=cleanLines(lines.join('\n'))
  const exact=query.trim().toLowerCase()
  if(!exact) return ''
  const symbols=codeSymbols(query)
  const words=exact.match(/[\p{Script=Han}]+|[\w.]+/gu)??[]
  const needles=symbols.length?symbols:words.flatMap(w=>/^[\p{Script=Han}]{9,}$/u.test(w)?[w,...terms(w)]:[w])
  let best=-1,score=0,at=0
  for(let i=0;i<lines.length;i++) {
    const lower=lines[i].toLowerCase()
    if(!lower) continue
    const hits=needles.filter(k=>lower.includes(k))
    if(!hits.length) continue
    const pos=lower.indexOf(exact)
    const value=hits.reduce((sum,w)=>sum+w.length,0)+(pos>=0?32:0)
    if(value>score) {
      best=i;score=value
      at=pos>=0?pos:lower.indexOf(hits.sort((a,b)=>b.length-a.length)[0])
    }
  }
  if(best<0) return ''
  const a=Math.max(0,best-2),b=Math.min(lines.length,best+3)
  const pieces=lines.slice(a,b).map((s,i)=>a+i===best?s.slice(Math.max(0,at-30),Math.max(0,at-30)+120):s.slice(0,26))
  return redact('L'+(a+offset+1)+'-L'+(b+offset)+' '+pieces.filter(Boolean).join('\n'))
}
