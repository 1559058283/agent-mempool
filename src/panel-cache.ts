import {safePath} from './agent-registry.js'
import type {SessionSource} from './session-sources.js'
import fs from 'node:fs'
import path from 'node:path'
import {checkoutMarker,git,workingRepo,type Repo} from './store.js'

// Ask Git once for linked checkout paths. Include both worktree and common configuration.
function identityStamp(paths:string[]) {
  const parts:string[]=[]
  for(const file of paths){
    const s=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false})
    if(!s){parts.push('-');continue}
    if(!s.isFile())return
    fs.accessSync(file,fs.constants.R_OK)
    parts.push([s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join(':'))
  }
  return parts.join('|')
}
export function panelResolver(resolve=workingRepo) {
  const entries=new Map<string,{marker:string,stamp:string,until:number,value:Repo,paths:string[]}>()
  return (cwd:string)=>{
    try {
      const checkout=checkoutMarker(fs.realpathSync(cwd))
      if(!checkout)return
      const {dir,git:dot,info}=checkout
      if(process.env.GIT_DIR||process.env.GIT_COMMON_DIR||process.env.GIT_WORK_TREE)return resolve(cwd)
      if(!info.isFile()&&!info.isDirectory())return resolve(cwd)
      const marker=info.dev+':'+info.ino
      const entry=entries.get(dir)
      if(entry?.marker===marker&&entry.until>Date.now()&&identityStamp(entry.paths)===entry.stamp)return entry.value
      entries.delete(dir)
      const value=resolve(cwd)
      if(!value)return
      let paths=[path.join(dot,'config'),path.join(dot,'config.worktree'),path.join(dot,'HEAD')]
      if(info.isFile()){
        try {
          const names=['config','config.worktree','HEAD','commondir']
          paths=git('-C',dir,'rev-parse','--path-format=absolute',...names.flatMap(name=>['--git-path',name])).split(/\r?\n/)
          if(paths.length!==names.length||!paths.every(p=>path.isAbsolute(p)))return value
          paths.push(dot)
        } catch {return value}
      }
      const stamp=identityStamp(paths)
      if(stamp){
        if(entries.size>=512)entries.clear()
        entries.set(dir,{marker,stamp,until:Date.now()+120000,value,paths})
      }
      return value
    } catch {return undefined} // A denied path must not be retried through a subprocess.
  }
}

// Virtual sessions share a SQLite file. A committed write may only touch its WAL.
export function previewStamp(s:SessionSource) {
  const virtual=(s.client==='opencode'&&s.file.includes('opencode.db#ses_'))||
    (s.client==='cursor'&&s.file.includes('state.vscdb#cursor-'))
  const file=virtual?s.file.slice(0,s.file.lastIndexOf('#')):s.file
  const parts=[JSON.stringify([s.client,s.cwd,s.generic,s.exported,s.externalMarkdown,s.mtime,s.size])]
  for(const name of virtual?[file,file+'-wal',file+'-shm',file+'-journal']:[file]) {
    const st=fs.lstatSync(name,{throwIfNoEntry:false,bigint:true})
    if(!st && name!==file) {parts.push('-');continue}
    if(!st?.isFile()||st.nlink!==1n||!safePath(name)) return
    fs.accessSync(name,fs.constants.R_OK)
    parts.push([st.dev,st.ino,st.mode,st.size,st.ctimeNs,st.mtimeNs].join(':'))
  }
  return parts.join('|')
}
