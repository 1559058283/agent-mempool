import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {local,redactLocal} from './store.js'
import {cleanLines,terms} from './evidence.js'
import {personalNotes} from './personal.js'
import type {SharedNote} from './a2a-context.js'

// Never expose a remote file parameter. Only the local owner can choose tiers.
export function extraNotes(layers:string[],query:string){
  const notes:SharedNote[]=layers.includes('personal')?personalNotes():[]
  const keywords=terms(query).filter(t=>t.length>1)
  function entries(parts:string[]){
    try{return fs.readdirSync(local(...parts),{withFileTypes:true}).filter(e=>!e.name.startsWith('.')&&!e.isSymbolicLink())}
    catch{return []}
  }
  for(const base of ['active','scratch','archive']){
    const cold=base==='archive'
    if(!layers.includes(cold?'cold':'hot'))continue
    for(const repo of entries([base]).filter(e=>e.isDirectory())){
      for(const group of entries([base,repo.name]).filter(e=>e.isDirectory())){
        const dir=[base,repo.name,group.name]
        for(const entry of entries(dir)){
          if(!entry.isFile()||!entry.name.endsWith('.md')||/^(injected|topics|MEMORY_INDEX)\.md$/i.test(entry.name))continue
          try{
            const f=local(...dir,entry.name)
            const stat=fs.lstatSync(f)
            if(!stat.isFile()||stat.nlink!==1||stat.size>32*1024*1024)continue
            const hash=createHash('sha256').update(f).digest('hex')
            const title=(cold?'冷池':'热池')+' · '+redactLocal(repo.name).slice(0,36)+' · '+hash.slice(0,8)
            if(!query){notes.push({hash,title,lines:[]});continue}
            const raw=fs.readFileSync(f,'utf8')
            if(!cold&&!/^---\r?\n[\s\S]*?pinned_cards:/m.test(raw))continue
            const lower=(title+' '+raw).toLowerCase()
            if(!keywords.some(k=>lower.includes(k.toLowerCase())))continue
            const lines=cleanLines(redactLocal(raw)).map(l=>l.slice(0,1800))
            notes.push({hash,title,lines,path:cold?[...dir,entry.name].join('/'):undefined})
          }catch{continue}
        }
      }
    }
  }
  return notes
}
