import fs from 'node:fs'
import path from 'node:path'
import {checkoutMarker,workingRepo,type Repo} from './store.js'

// Cache only Git identity. Permissions, cards, sessions and workflow state stay live.
export function panelResolver(resolve=workingRepo) {
  const entries=new Map<string,{stamp:string,until:number,value?:Repo}>()
  return (cwd:string)=>{
    try {
      const real=fs.realpathSync(cwd)
      const marker=checkoutMarker(real)
      if(!marker)return undefined
      const {dir,git,info}=marker
      // Linked worktrees and submodules can have a separate common config.
      if(!info.isDirectory())return resolve(cwd)
      const config=fs.statSync(path.join(git,'config'),{throwIfNoEntry:false})
      if(!config)return resolve(cwd)
      const stamp=[dir,info.ino,config.ino,config.ctimeMs,config.size].join(':')
      const entry=entries.get(real)
      if(entry?.stamp===stamp && entry.until>Date.now()) return entry.value
      const value=resolve(cwd)
      if(entries.size>=512) entries.clear()
      entries.set(real,{stamp,value,until:Date.now()+120000})
      return value
    } catch {return undefined} // Never retry a denied path through another process.
  }
}
