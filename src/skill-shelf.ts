import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {parse} from 'yaml'
import {unpack,type Pack} from './skill-remote.js'
import {createHash} from 'node:crypto'
import {local,locked,redact,replace} from './store.js'

const exists=(p:string)=>fs.lstatSync(p,{throwIfNoEntry:false})
const valid=(name:string)=>/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name)
function description(dir:string){
  const doc=path.join(dir,'SKILL.md'),stat=exists(doc)
  if(!stat?.isFile()||stat.size>512000)return
  const header=fs.readFileSync(doc,'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if(!header)return
  const meta=parse(header[1],{maxAliasCount:0})
  if(meta?.name!==path.basename(dir)||typeof meta.description!=='string')return
  return redact(meta.description).replace(/\s+/g,' ').trim().slice(0,180)
}
const peerName='mempool-peer'
const peerGuide=()=>fs.readFileSync(new URL('../config/mempool-peer.md',import.meta.url),'utf8')
type Option={name:string,detail:string,source:string,packs?:Record<string,Pack>,folder?:string,also?:string[],archery?:{test:string,prod:string}}
function options(){
  const items=new Map<string,Option>()
  items.set(peerName,{name:peerName,detail:'仅查同事分享的笔记。查库、查日志可独立使用，无需开启协作。',source:'随应用提供 · 按需启用'})
  const file=local('team-skills.json')
  if(exists(file)?.isFile()){
    const list:Option[]=JSON.parse(fs.readFileSync(file,'utf8'))
    for(const row of list){
      if(!valid(row.name)||items.has(row.name)||(!row.packs&&(!row.folder||!path.isAbsolute(row.folder))))continue
      const also=row.also??[]
      if(!Array.isArray(also)||also.some(n=>typeof n!=='string'||!valid(n)||n===peerName||n===row.name))continue
      const c=row.archery
      const archery=row.name.endsWith('-archery-query')&&c&&typeof c.test==='string'&&typeof c.prod==='string'&&valid(c.test)&&valid(c.prod)&&c.test!==c.prod?{test:c.test,prod:c.prod}:undefined
      items.set(row.name,{name:row.name,also,archery,packs:row.packs,detail:redact(row.detail).slice(0,180),source:redact(row.source).slice(0,100),folder:row.folder})
    }
  }
  return items
}
function installOne(option:Option,shelf:string){
  const {name,folder}=option
  if(option.packs){
    const tmp=fs.mkdtempSync(path.join(path.dirname(shelf),'skill-pack-'))
    try{
      unpack(option.packs[name],name,tmp)
      if(!importShelf(tmp,shelf,name))throw Error()
    }finally{fs.rmSync(tmp,{recursive:true,force:true})}
    return
  }
  if(folder){
    if(!importShelf(folder,shelf,name))throw Error()
    return
  }
  if(name!==peerName)throw Error()
  const data=peerGuide()
  const dir=path.join(shelf,name)
  fs.mkdirSync(dir,{mode:0o700})
  try{fs.writeFileSync(path.join(dir,'SKILL.md'),data,{mode:0o600,flag:'wx'})}
  catch(e){fs.rmdirSync(dir);throw e}
}
function importShelf(src:string,shelf:string,only?:string){
  const tmp=fs.mkdtempSync(path.join(path.dirname(shelf),'skill-import-'))
  const added:string[]=[]
  try{
    if(!path.isAbsolute(src)){
      if(!/^https:\/\/[\w.-]+(?::\d+)?\/[\w./-]+$/.test(src))throw Error()
      const dest=path.join(tmp,'repo')
      execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','-c','http.followRedirects=false','clone','--depth=1','--no-local','--',src,dest],
        {cwd:tmp,stdio:'ignore',timeout:45000,env:{HOME:os.homedir(),PATH:'/usr/bin:/bin',GIT_TERMINAL_PROMPT:'0',GIT_ALLOW_PROTOCOL:'https',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}})
      src=dest
    }
    if(!exists(src)?.isDirectory())throw Error()
    if(exists(path.join(src,'skills'))?.isDirectory())src=path.join(src,'skills')
    let bytes=0,count=0
    for(const name of only?[only]:fs.readdirSync(src).filter(valid)){
      const dir=path.join(src,name),dest=path.join(shelf,name)
      if(!exists(dir)?.isDirectory()||exists(dest)||!description(dir))continue
      const staging=path.join(tmp,name+'-copy')
      fs.cpSync(dir,staging,{recursive:true,filter:p=>{
        if(/^(?:\.|node_modules$|__pycache__$)|secret|credentials|^auth\.json$|\.pem$/i.test(path.basename(p)))return false
        const f=fs.lstatSync(p)
        if(!f.isFile()&&!f.isDirectory()||++count>2000||(bytes+=f.size)>32*1024*1024)throw Error()
        return true
      }})
      fs.renameSync(staging,dest);added.push(dest)
    }
    return added.length
  }catch(e){for(const dir of added)fs.rmSync(dir,{recursive:true,force:true});throw e}
  finally{fs.rmSync(tmp,{force:true,recursive:true})}
}
export async function skillShelf(action:string,value=''){
  const shelf=local('skill-shelf')
  const roots=[process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),process.env.CLAUDE_CONFIG_DIR||path.join(os.homedir(),'.claude')]
  const links=(name:string)=>[...new Set(roots.map(root=>path.resolve(root,'skills',name)))]
  const owned=(file:string,dir:string)=>exists(file)?.isSymbolicLink()&&fs.readlinkSync(file)===dir
  const state=(name:string,dir:string)=>links(name).some(p=>exists(p)&&!owned(p,dir))?'external':links(name).some(p=>owned(p,dir))?'on':'off'
  return locked(shelf,()=>{
    fs.mkdirSync(shelf,{recursive:true,mode:0o700})
    // Upgrade only our exact previous guide. Preserve edited or external installations.
    const guide=local('skill-shelf',peerName,'SKILL.md')
    if(exists(guide)?.isFile()&&createHash('sha256').update(fs.readFileSync(guide)).digest('hex')==='8f0e697e2fd7700a68f79c25d0202ec734935f3b86fe8bf2ee1385f549c914a8')replace(guide,peerGuide())
    const available=options()
    const hidden=new Set([...available.values()].flatMap(o=>o.also??[]))
    const members=(name:string)=>[name,...available.get(name)?.also??[]]
    const statusOf=(name:string)=>state(name,local('skill-shelf',name))
    let added=0
    if(action==='import')added=importShelf(value,shelf)
    else if(action==='on'||action==='off'){
      if(!valid(value)||hidden.has(value))throw Error()
      const targets=members(value).filter(n=>statusOf(n)!=='external')
      if(!targets.length)throw Error()
      const option=available.get(value)
      const changed:[string,string][]=[]
      const downloaded:string[]=[]
      try{
        for(const name of targets){
          const dir=local('skill-shelf',name)
          if(action==='on'&&!exists(dir)&&option){installOne({...option,name},shelf);downloaded.push(dir)}
          if(action==='on'&&!description(dir))throw Error()
          for(const file of links(name)){
            if(action==='off'){
              if(!owned(file,dir))continue
              fs.unlinkSync(file)
            }else{
              if(owned(file,dir))continue
              fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
              fs.symlinkSync(dir,file)
            }
            changed.push([file,dir])
          }
        }
      }catch(e){
        for(const [file,dir] of changed.reverse()){
          if(action==='on'&&owned(file,dir))fs.unlinkSync(file)
          if(action==='off'&&!exists(file))fs.symlinkSync(dir,file)
        }
        for(const dir of downloaded)fs.rmSync(dir,{recursive:true,force:true})
        throw e
      }
    }else if(action!=='list')throw Error()
    const names=new Set([...available.keys(),...fs.readdirSync(shelf).filter(valid)])
    const rows=[...names].filter(n=>!hidden.has(n)).flatMap(name=>{
      const dir=local('skill-shelf',name),option=available.get(name),saved=description(dir)
      const states=members(name).map(statusOf)
      const status=states.every(s=>s==='external')?'external':states.includes('off')?'off':'on'
      const detail=option?.detail||saved
      const source=status==='external'?'由其他方式安装 · 未检查登录状态':states.includes('external')?'已有部分安装 · 开关仅管理其余组件':saved?'已下载到本机':option?.source
      return detail?[{name,detail,state:status,source,archery:option?.archery}]:[]
    })
    return {rows,added}
  })
}
