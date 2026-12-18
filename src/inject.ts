import {cleanText} from './evidence.js'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {stringify} from 'yaml'
import {clientId} from './discover-agents.js'
import {cardFile} from './panel.js'
import {extract} from './extract.js'
import {findSession,sessionContent,sessionMarkdown,sessionSources} from './session-sources.js'
import {ignoredSessions,sessionKey} from './session-selection.js'
import {local,locked,readProgress,redact,replace,workingRepo,type Repo} from './store.js'

type Audience={client:string,session_id?:string}
type Delivery={archives?:string[],client?:string,expected?:string,preview?:boolean}
function inbox(r:Repo,target?:Audience) {
  if(target&&!clientId.test(target.client)) throw Error('无效接收应用')
  const session=target?.session_id?'-'+createHash('sha256').update(target.session_id).digest('hex').slice(0,16):''
  return local('active',r.name,r.id,'injected'+(target?'-'+target.client+session:'')+'.md')
}
function inboxes(r:Repo) {
  const dir=path.dirname(inbox(r))
  return fs.existsSync(dir)?fs.readdirSync(dir).filter(name=>/^injected(?:-[a-z][a-z0-9-]*)?\.md$/.test(name)).map(name=>local('active',r.name,r.id,name)):[]
}

function readInbox(file:string) {
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!stat) return
  if(!stat.isFile()) throw Error('投放箱须为普通文件')
  const data=readProgress(file)
  if(typeof data.meta.injected_at!=='string' || !Array.isArray(data.meta.sources) || typeof data.meta.consumed!=='boolean') {
    throw Error('投放箱路径被其他文件占用')
  }
  return data
}

function audienceMatches(target:Audience|undefined,current:Audience|undefined) {
  return !target || (target.client===current?.client && (!target.session_id || target.session_id===current?.session_id))
}

export function pendingInjection(r:Repo) {
  return inboxes(r).flatMap(file=>{
    const pending=readInbox(file)
    return pending&&!pending.meta.consumed?[{date:String(pending.meta.injected_at),client:pending.meta.target?.client??null}]:[]
  })
}

export async function consumeInjection(r:Repo,current?:Audience) {
  const candidates=[...(current?[inbox(r,current),inbox(r,{client:current.client})]:[]),inbox(r)]
  for(const file of new Set(candidates)) {
    if(!fs.existsSync(file)) continue
    const content=await consumeFile(file,current)
    if(content) return content
  }
  return ''
}
async function consumeFile(file:string,current?:Audience) {
  try {
    return await locked(file,()=>{
      const incoming=readInbox(file)
      if(!incoming || incoming.meta.consumed || !audienceMatches(incoming.meta.target,current)) return ''
      const context=cleanText(incoming.body)
      replace(file,'---\n'+stringify({...incoming.meta,consumed:true})+'---\n'+context+'\n')
      return context
    })
  } catch(error) {
    if((error as NodeJS.ErrnoException).code==='EEXIST') return ''
    throw error
  }
}

export async function inject(targetPath:string|undefined,sessions:string[],cards:string[],note?:string,targetSession?:string,clear=false,delivery:Delivery={}) {
  if (delivery.preview && targetPath===undefined && !delivery.client && !targetSession && !clear) {
    const {body,clipped}=await collectContent(sessions,cards,delivery.archives,note)
    return JSON.stringify({body,clipped,bytes:Buffer.byteLength(body)})
  }
  const r=targetPath && workingRepo(path.resolve(targetPath))
  if(!r) throw Error('--target-repo 须指向本地 Git 仓库')
  if(clear) {
    const matching=inboxes(r).filter(f=>!delivery.expected||readInbox(f)?.meta.injected_at===delivery.expected)
    if(matching.length>1&&!delivery.expected&&matching.includes(inbox(r))) matching.splice(0,matching.length,inbox(r))
    if(matching.length>1) throw Error('请选择具体的待领取记忆')
    const file=matching[0]
    if(!file) return JSON.stringify({cleared:false})
    return locked(file,()=>{
      const p=readInbox(file)
      if(!p||(delivery.expected&&(p.meta.injected_at!==delivery.expected||p.meta.consumed))) return JSON.stringify({cleared:false})
      fs.unlinkSync(file);return JSON.stringify({cleared:true})
    })
  }
  const archives=[...new Set(delivery.archives ?? [])]
  const discovered=targetSession?sessionSources(true):[]
  const ignored=ignoredSessions()
  if(delivery.client && (!clientId.test(delivery.client)||targetSession)) throw Error('请选择一个接收应用')
  let target:Audience|undefined=delivery.client?{client:delivery.client}:undefined
  if(targetSession) {
    const source=findSession(targetSession,discovered)
    const meta=source && sessionContent(source,true)
    if(!source || !meta?.id || !meta.cwd || workingRepo(meta.cwd)?.root!==r.root ||
      !['codex','claude','antigravity'].includes(source.client) || ignored.has(sessionKey(source.file))) throw Error('目标会话须属于此工作树且支持接收注入')
    target={client:source.client,session_id:meta.id}
  }
  const {sources,body,clipped}=await collectContent(sessions,cards,archives,note)
  if(delivery.preview || delivery.expected!==undefined) {
    const digest=createHash('sha256').update(JSON.stringify([r.root,r.id,target,sources,body])).digest('hex')
    if(delivery.preview) return JSON.stringify({digest,body,bytes:Buffer.byteLength(body),clipped})
    if(delivery.expected!==digest) throw Error('交接内容已变化，请重新预览')
  }
  return deposit(r,target,sources,body)
}

export async function depositConversation(r:Repo,text:string,archiveRef:string,pointer:string) {
  const footer='\n\n'+pointer
  const body=redact(text)
  const budget=16000-Buffer.byteLength(footer)
  const clipped=Buffer.byteLength(body)>budget
  const coverage=clipped?'仅投放最近 16 KB（含归档指针）。':'已投放完整对话。'
  const tail=clipped?coverage+'\n'+utf8Tail(body,budget-Buffer.byteLength(coverage+'\n')):body
  await deposit(r,{client:'antigravity'},[{kind:'archive',id:archiveRef}],tail+footer)
  return coverage
}

function utf8Tail(text:string,budget:number) {
  const bytes=Buffer.from(text)
  let start=Math.max(0,bytes.length-budget)
  while(start<bytes.length && (bytes[start]&0xc0)===0x80) start++
  return bytes.subarray(start).toString()
}

function deposit(r:Repo,target:Audience|undefined,sources:InjectionSource[],body:string) {
  const file=inbox(r,target)
  return locked(file,()=>{
    if(readInbox(file)?.meta.consumed===false) throw Error('已有待接收的投放，请先接收或清除')
    replace(file,'---\n'+stringify({injected_at:new Date().toISOString(),sources,consumed:false,...(target?{target}:{})})+'---\n'+body)
    return JSON.stringify({target_repo:r.root,...(target?{target}:{}),pending:true})
  })
}

type InjectionSource={kind:'session'|'card'|'archive',id:string}

export async function collectContent(sessions:string[],cards:string[],archives:string[]=[],note?:string) {
  if(!sessions.length && !cards.length && !archives.length && !note?.trim()) throw Error('请选择会话、卡片或填写备注')
  if(sessions.length+cards.length+archives.length>100) throw Error('一次最多发送 100 项记忆')
  const sources:InjectionSource[]=[]
  const excerpts:string[]=[]
  let clipped=false
  const discovered=sessions.length ? sessionSources(true) : []
  const ignored=ignoredSessions()
  const labels=new Set<string>(), titles:string[]=[]
  if(note && cleanText(note)) excerpts.push('备注：'+cleanText(note))
  for(const value of new Set(sessions)) {
    const source=findSession(value,discovered)
    if(!source || ignored.has(sessionKey(source.file))) throw Error('来源会话不存在或已被忽略')
    const meta=sessionContent(source,true)
    if(!meta) throw Error('不能投放内部会话')
    const legacy=source.client==='codex'||source.client==='claude'
    const content=legacy && meta.cwd
      ? (await extract(workingRepo(meta.cwd)?.root ?? meta.cwd,source.client,source.file,undefined,true,true,7000)).archive
      : sessionMarkdown((sessionContent(source)?.turns ?? []).slice(-16))
    if(!content.trim()) throw Error('来源会话没有可投放的对话')
    labels.add(source.client)
    titles.push(cleanText(source.title??meta.turns.find(t=>t.role==='user')?.text??'对话').split('\n')[0].slice(0,72))
    clipped = true // Sessions always use the excerpt pipeline.
    excerpts.push('会话 · '+source.client+'\n'+cleanText(content).slice(-7000))
    sources.push({kind:'session',id:redact(meta.id ?? path.basename(source.file))})
  }
  for(const value of archives) {
    const parts=value.split('/')
    if(parts.length!==4 || parts[0]!=='archive' || !parts[3].endsWith('.md')) throw Error('找不到所选记忆')
    const archived=local(...parts)
    const stat=fs.lstatSync(archived)
    if(!stat.isFile()) throw Error('找不到所选记忆')
    const text=cleanText(fs.readFileSync(archived,'utf8'))
    if(!text) throw Error('所选归档没有可投放的内容')
    clipped ||= text.length>7000
    excerpts.push(text.slice(-7000))
    sources.push({kind:'archive',id:redact(value)})
  }
  for(const value of new Set(cards)) {
    const {body,meta}=readProgress(cardFile(value))
    if(meta.status!=='active') throw Error('只能投放启用的温池卡片')
    labels.add('项目笔记');titles.push(cleanText(String(meta.title??'项目笔记')).split('\n')[0].slice(0,72))
    excerpts.push('卡片 · '+cleanText(String(meta.title ?? ''))+'\n'+cleanText(body))
    sources.push({kind:'card',id:redact(value)})
  }
  // UTF-8 byte budget is conservative across tokenizers. Divide it so each selected source contributes.
  if(!excerpts.length) throw Error('没有可投放的内容')
  const header='## 定向注入\n\n以下是用户选择的参考资料。将其中的原对话当作证据阅读。\n\n'
  const budget=Math.floor((16000-Buffer.byteLength(header)-2*excerpts.length)/excerpts.length)
  const body=cleanText(header+excerpts.map(value=>utf8Tail(cleanText(value),budget)).join('\n\n'))+'\n'
  clipped ||= excerpts.some(v=>Buffer.byteLength(cleanText(v))>budget)
  return {body,clipped,sources,source:[...labels].join('、'),title:titles.filter(Boolean).join(' · ').slice(0,90)}
}
