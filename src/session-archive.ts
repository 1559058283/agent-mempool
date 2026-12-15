import {scheduleXerj} from './xerj-sync.js'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {ignoredSessions,sessionKey} from './session-selection.js'
import {extract} from './extract.js'
import {sessionContent,sessionMarkdown,sessionSources,type SessionSource} from './session-sources.js'
import {sidecar} from './sidecar.js'
import {create,home,local,redactLocal,workingRepo,type Repo} from './store.js'

export function archivePaths(source:SessionSource,r?:Repo) {
  const identity=createHash('sha256').update(source.file).digest('hex').slice(0,24)
  const revision=createHash('sha256').update(JSON.stringify([source.mtime,source.size])).digest('hex').slice(0,12)
  const output=local('archive',r?.name ?? 'unscoped',r?.id ?? source.client,source.client+'-'+identity+'-'+revision+'.md')
  return {output,facts:output.replace(/\.md$/,'-sidecar.jsonl')}
}

export function archiveVersion(source:SessionSource,r?:Repo) {
  try {
    const {output,facts}=archivePaths(source,r)
    return fs.lstatSync(output,{throwIfNoEntry:false})?.isFile()===true && fs.lstatSync(facts,{throwIfNoEntry:false})?.isFile()===true
  } catch {return false}
}

export async function archiveSession(input:string|undefined,client?:string) {
  if(!input) throw Error('请指定 --session')
  const source=sessionSources(true).find(item=>item.file===path.resolve(input) && (!client || item.client===client))
  if(!source) throw Error('找不到受支持的本机会话')
  return archiveSource(source)
}

export async function archiveSource(source:SessionSource) {
  if(ignoredSessions().has(sessionKey(source.file))) throw Error('请先恢复该会话')
  const preview=sessionContent(source,true)
  if(!preview) throw Error('该会话属于内部子会话')
  const r=preview.cwd ? workingRepo(preview.cwd) : undefined
  const {output,facts}=archivePaths(source,r)
  if(archiveVersion(source,r)) return JSON.stringify({archived:true,path:path.relative(home,output),reused:true})
  const legacy=!source.exported && (source.client==='codex' || source.client==='claude')
  const content=legacy ? (await extract(r?.root,source.client,source.file,undefined,true,true)).archive :
    sessionMarkdown(sessionContent(source)?.turns ?? [])
  if(!content?.trim()) throw Error('没有可以归档的对话文本')
  const clean=redactLocal(content).trimEnd()+'\n'
  const relative=path.relative(home,output)
  const factText=sidecar(clean.trimEnd().split(/\r?\n/))
    .map(e=>JSON.stringify({...e,ref:relative+':L'+e.line})).join('\n')+'\n'
  for(const [file,value] of [[output,clean],[facts,factText]]) {
    try {create(file,value)} catch(error) {
      if((error as NodeJS.ErrnoException).code!=='EEXIST') throw error
    }
  }
  scheduleXerj('archive')
  return JSON.stringify({archived:true,path:relative,sidecar:path.relative(home,facts)})
}
