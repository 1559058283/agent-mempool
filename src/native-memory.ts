import fs from 'node:fs'
import path from 'node:path'
import {createHash, randomUUID} from 'node:crypto'
import {parse, stringify} from 'yaml'
import {entries, readSafe, safePath, userHome} from './agent-registry.js'
import {claudeHome} from './session-sources.js'
import {cards, knowledgePaths, memoryIndex} from './recall.js'
import {create, local, locked, redact, replace, workingRepo} from './store.js'
import {recordImport} from './import-library.js'
import {scheduleXerj} from './xerj-sync.js'

const hermesDir=()=>path.join(process.env.HERMES_HOME || path.join(userHome(),'.hermes'),'memories')
const limit=2*1024*1024
const markdown=(dir:string)=>entries(dir).filter(e=>e.isFile()&&!e.name.startsWith('.')&&e.name.endsWith('.md')).map(e=>path.join(dir,e.name))
const dirs=(dir:string)=>entries(dir).filter(e=>e.isDirectory()&&!e.name.startsWith('.')).map(e=>path.join(dir,e.name))

function sources() {
  const projects=local('projects')
  const roots=dirs(projects)
  const shared=roots.flatMap(root=>[root,...dirs(root)]).flatMap(root=>markdown(path.join(root,'changes')))
  return [
    ...dirs(path.join(claudeHome(),'projects')).flatMap(p=>markdown(path.join(p,'memory'))).map(file=>({file,source:'claude'})),
    ...markdown(hermesDir()).map(file=>({file,source:'hermes'})),
    ...shared.map(file=>({file,source:'mempool'}))
  ]
}

function note(row:{file:string,source:string}) {
  const raw=readSafe(row.file,limit)
  if(!raw.trim()) return
  let body=raw, title=path.basename(row.file,'.md'),type='fact'
  if(row.source==='mempool') {
    const front=/^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(raw)
    if(!front) return
    let meta
    try {meta=parse(front[1])} catch {return}
    if(meta?.status!=='active'||meta.superseded_by||!['rule','fact'].includes(meta.memory_type)) return
    body=raw.slice(front[0].length);title=String(meta.title||title);type=meta.memory_type
  }
  return {...row,title:redact(title).split(/[\r\n]/)[0].slice(0,100),body:redact(body),type}
}
export function memoryChoices() {
  return sources().flatMap(row=>{
    const item=note(row)
    return item?[{file:row.file,source:row.source,title:item.title,preview:item.body.slice(0,520)}]:[]
  })
}

function ensureDir(dir:string) {
  if(!fs.existsSync(dir)) {
    ensureDir(path.dirname(dir))
    fs.mkdirSync(dir,{mode:0o700,recursive:true})
  }
  if(!safePath(dir)||!fs.statSync(dir).isDirectory()) throw Error('目标记忆目录无效')
}

export async function importNotes(target:string|undefined,repoPath:string|undefined,files:string[]) {
  const r=repoPath&&workingRepo(path.resolve(repoPath))
  if(!r||!target||!['shared','claude','hermes'].includes(target)||!files.length||files.length>100) throw Error('请选择项目、目标及 1–100 条记忆')
  const available=new Map(sources().map(row=>[row.file,row]))
  const notes=[...new Set(files)].map(f=>{const row=available.get(f),n=row&&note(row);if(!n)throw Error('来源记忆已变化');return n})
  const dir=target==='shared'?local(...knowledgePaths(r)[0],'changes'):target==='hermes'?hermesDir():
    path.join(claudeHome(),'projects',r.root.replace(/[^a-zA-Z0-9]/g,'-'),'memory')
  ensureDir(dir)
  const items:{title:string,project:string}[]=[]
  await locked(path.join(dir,'memory-import'),()=>{
    const known=new Set(target==='shared'?cards(r).map(c=>redact(c.body).trim()):markdown(dir).map(f=>redact(readSafe(f,limit)).trim()))
    const index=path.join(dir,'MEMORY.md')
    let prior=''
    if(target==='claude'&&fs.lstatSync(index,{throwIfNoEntry:false})) {
      if(!safePath(index)||!fs.lstatSync(index).isFile()||fs.statSync(index).size>limit) throw Error('Claude 记忆索引无法安全更新')
      prior=fs.readFileSync(index,'utf8')
    }
    const added:string[]=[],links:string[]=[]
    try {
      for(const n of notes) {
        if(known.has(n.body.trim())) continue
        const slug=n.title.replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,40)||'memory'
        const hash=createHash('sha256').update(n.body).digest('hex').slice(0,12)
        let name=slug+'-'+hash+'.md',suffix=1
        while(fs.lstatSync(path.join(dir,name),{throwIfNoEntry:false})) name=slug+'-'+hash+'-'+(++suffix)+'.md'
        const out=path.join(dir,name)
        create(out,target==='shared'?'---\n'+stringify({title:n.title,status:'active',memory_type:n.type,verified_source:false})+'---\n'+n.body:n.body)
        added.push(out);known.add(n.body.trim())
        links.push('- ['+n.title.replace(/[\[\]\\]/g,'')+']('+name+')')
        items.push({title:n.title,project:r.name})
      }
      if(target==='claude'&&links.length) {
        if(notes.some(n=>n.file===index)) throw Error('请选择目标索引以外的来源笔记')
        const prefix=prior+(prior && !prior.endsWith('\n')?'\n':'')
        if(prefix.split('\n').length-1+links.length>200) throw Error('Claude MEMORY.md 已达到 200 行上限')
        const fd=fs.openSync(index,fs.constants.O_APPEND|fs.constants.O_CREAT|fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK,0o600)
        try {
          const st=fs.fstatSync(fd)
          if(!st.isFile()||st.nlink!==1||st.size!==Buffer.byteLength(prior)) throw Error('Claude 记忆索引已变化，请重新导入')
          fs.writeSync(fd,prefix.slice(prior.length)+links.join('\n')+'\n')
        } finally {fs.closeSync(fd)}
      }
      if(target==='shared'&&added.length) {
        const file=local('projects',r.name,r.id,'MEMORY_INDEX.md')
        ensureDir(path.dirname(file));replace(file,memoryIndex(cards(r)))
      }
    } catch(err) {for(const f of added) fs.unlinkSync(f);throw err}
  })
  if(items.length) {
    if(target==='shared') scheduleXerj('projects')
    await recordImport({id:randomUUID(),kind:'memory',date:new Date().toISOString(),source:[...new Set(notes.map(n=>n.source))].join(' + '),target,project:r.name,count:items.length,items})
  }
  return {count:items.length,skipped:notes.length-items.length}
}
