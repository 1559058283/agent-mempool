import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {workingRepo} from './store.js'
import {sessionSources} from './session-sources.js'
import {readSession} from './session-ir.js'
import {exporter} from './session-exporters.js'
import {recordImport} from './import-library.js'
import {userHome} from './agent-registry.js'
import {collectContent} from './inject.js'

export async function importSession(target:string|undefined,repoPath:string|undefined,sessions:string[],cards:string[],scope='home') {
  if(!['home','project','personal'].includes(scope)) throw Error('scope 仅支持 home、project 或 personal')
  const personal=scope==='personal'
  if(personal&&(repoPath!==undefined||!['codex','claude'].includes(target??''))) throw Error('不关联项目仅适用于 Codex 或 Claude，不能同时指定项目')
  if(!target) throw Error('请选择目标 AI')
  const write=exporter(target), files=[...new Set(sessions)]
  if(!files.length&&!cards.length) throw Error('请选择会话')
  if(target==='antigravity' && files.length>1) throw Error('请逐条投放并领取 Antigravity 会话')
  const sources=files.length?sessionSources(true):[], fallback=repoPath?path.resolve(repoPath):userHome()
  const drafts=files.map(f=>readSession(f,sources,fallback))
  if(cards.length) {
    const {title,body}=await collectContent([],cards)
    const note={role:'user' as const,text:body}
    if(drafts.length) drafts.forEach(s=>s.turns.push(note))
    else drafts.push({version:1,id:randomUUID(),sourceClient:'项目笔记',title,cwd:fallback,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),turns:[note]})
  }
  const deliveries=[],errors:string[]=[]
  for(const s of drafts) {
    try {
      if(personal) s.cwd=userHome()
      const repo=personal?undefined:workingRepo(repoPath?fallback:s.cwd)
      if(scope==='project'&&repoPath&&!repo) throw Error('所选项目不可用，请重新选择')
      const result=await write(s,{repo,scope})
      deliveries.push({...result,target,title:s.title,turnCount:s.turns.length,archiveRef:s.archiveRef})
      const project=repo?.name||path.basename(s.cwd)
      try {await recordImport({id:randomUUID(),date:new Date().toISOString(),source:s.sourceClient,target,project,count:1,items:[{title:s.title,project}]})}
      catch {console.error('会话已迁移，导入历史未更新')}
    } catch(error) {if(drafts.length===1) throw error;errors.push(s.title+'：迁移失败')}
  }
  return JSON.stringify(drafts.length===1?deliveries[0]:{deliveries,errors})
}
