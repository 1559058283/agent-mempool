import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {codexHome,records,sessionContent,sessionSources,type SessionSource} from './session-sources.js'
import {archiveSource} from './session-archive.js'
import {discoverAgents} from './discover-agents.js'
import {inject} from './inject.js'
import {local,locked,redactLocal,replace,workingRepo} from './store.js'

type Item={title:string,project:string|null}
type ImportRecord={kind?:'memory'|'session',id:string,date:string,source:string,target:string|null,project:string|null,count:number,items:Item[]}
type SavedMemory=Item & {path:string,client:string,date:string}
const historyFile=()=>local('import-history.json')
const text=(value:string)=>redactLocal(value).split(/[\r\n]/,1)[0].trim().slice(0,120)

function dataFile(file:string):unknown {
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!stat) return
  if(!stat.isFile()||stat.size>4*1024*1024) throw Error('导入记录暂时无法读取')
  return JSON.parse(fs.readFileSync(file,'utf8'))
}
const paragraph=(value:unknown)=>typeof value==='string'
export function importHistory():ImportRecord[] {
  const data=dataFile(historyFile())
  if(data===undefined) return []
  if(!Array.isArray(data)||!data.every(row=>row&&paragraph(row.id)&&paragraph(row.date)&&paragraph(row.source)&&
      (row.target===null||paragraph(row.target))&&(row.project===null||paragraph(row.project))&&Array.isArray(row.items)&&
      row.items.every((item:Item)=>item&&paragraph(item.title)&&(item.project===null||paragraph(item.project)))&&row.count===row.items.length)) {
    throw Error('导入记录格式无效')
  }
  return data.map(row=>({kind:row.kind === "memory" ? "memory" as const : "session" as const,id:row.id,date:row.date,source:text(row.source),target:row.target?text(row.target):null,
    project:row.project?text(row.project):null,count:row.count,items:row.items.map((item:Item)=>({title:text(item.title),project:item.project?text(item.project):null}))}))
    .sort((a,b)=>b.date.localeCompare(a.date))
}

export function indexedTitles() {
  const file=path.join(codexHome(),'session_index.jsonl')
  const titles=new Map<string,string>()
  if(fs.lstatSync(file,{throwIfNoEntry:false})?.isFile()) for(const row of records(fs.readFileSync(file,'utf8'))) {
    if(typeof row?.id==='string' && typeof row.thread_name==='string') titles.set(row.id,row.thread_name)
  }
  return titles
}

export function savedMemories():SavedMemory[] {
  const dir=local('saved-imports')
  if(!fs.existsSync(dir)) return []
  return fs.readdirSync(dir,{withFileTypes:true}).filter(row=>row.isFile()&&row.name.endsWith('.json')).flatMap(row=>{
    try {
      const item=dataFile(local('saved-imports',row.name)) as SavedMemory
      if(!item||!paragraph(item.path)||!paragraph(item.title)||!paragraph(item.client)||!paragraph(item.date)||
        !fs.lstatSync(local(...item.path.split('/')),{throwIfNoEntry:false})?.isFile()) return []
      return [{path:item.path,title:text(item.title),project:item.project?text(item.project):null,client:text(item.client),date:item.date}]
    } catch {return []}
  }).sort((a,b)=>b.date.localeCompare(a.date))
}

export async function importSessions(client:string|undefined,files:string[],targetPath?:string,targetClient?:string) {
  const selected=[...new Set(files)]
  if(!client||!selected.length||selected.length>100) throw Error('请勾选 1–100 条对话')
  const project=targetPath?workingRepo(path.resolve(targetPath)):undefined
  if(Boolean(targetClient)!==Boolean(project)) throw Error('请选择要接收的应用和项目')
  const candidates=sessionSources(true)
  if(targetClient && (targetClient===client||!(await discoverAgents(candidates.map(row=>row.client),project?[project.root]:[]))
    .some(app=>app.client===targetClient&&app.connected))) throw Error('请选择另一款已连通的应用')
  const byPath=new Map<string,SessionSource>(candidates.filter(row=>row.client===client).map(row=>[row.file,row]))
  const date=new Date().toISOString()
  const batch:ImportRecord={id:randomUUID(),date,source:client,target:null,project:null,count:0,items:[]}
  const titles=indexedTitles()
  const archived:string[]=[]
  let skipped=0
  for(const file of selected) {
    const source=byPath.get(file)
    if(!source) {skipped++;continue}
    try {
      const meta=sessionContent(source,true)
      if(!meta) {skipped++;continue}
      const result=JSON.parse(await archiveSource(source))
      const explicit=source.title || (client==='codex' && meta.id?titles.get(meta.id):undefined)
      // A first prompt is useful for preview but is not persisted as an import title.
      const title=text(explicit || ('对话 · '+new Date(source.mtime).toISOString().slice(0,16).replace('T',' ')))
      const name=meta.cwd?workingRepo(meta.cwd)?.name:undefined
      const item={title,project:name?text(name):null}
      const entry=local('saved-imports',path.basename(result.path,'.md')+'.json')
      await locked(entry,()=>replace(entry,JSON.stringify({...item,path:result.path,client,date})))
      archived.push(result.path)
      if(!result.reused||targetClient) batch.items.push(item)
    } catch {skipped++}
  }
  let deliveryFailed=false
  if(project && targetClient && archived.length) {
    try {
      await inject(project.root,[],[],undefined,undefined,false,{archives:archived,client:targetClient})
      batch.target=targetClient
      batch.project=text(project.name)
    } catch {deliveryFailed=true}
  }
  batch.count=batch.items.length
  if(batch.count) await recordImport(batch)
  return JSON.stringify({count:archived.length,skipped,delivery_failed:deliveryFailed})
}

export async function recordImport(batch:ImportRecord) {
  const file=historyFile()
  await locked(file,()=>replace(file,JSON.stringify([{kind:"session",...batch},...importHistory()].slice(0,60))+'\n'))
}
