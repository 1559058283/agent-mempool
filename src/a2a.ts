// Memora's private-chat handshake, scoped to a Vanish bot. No privileged agent or shell dispatch.
import fs from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {createHash,randomUUID} from 'node:crypto'
import {create,local,locked,readProgress,redact,replace} from './store.js'
import {selectContext,summarize,type Focus} from './a2a-context.js'
import {cleanLines} from './evidence.js'

const invite='⟦A2A⟧ INVITE', close='⟦A2A⟧ CLOSE'
type Grant={path:string,hash:string}
type Peer={focus?:Focus,invitationId?:string,request?:'human'|'protocol',owner:string,bot:string,code:string,conv:string,status:'pending'|'active'|'closed',until:number,
  left:number,seen:string[],cards:Grant[]}
type Event={owner:string,bot:string,code:string,conv:string,id:string,text:string}
type Send=(code:string,conv:string,text:string)=>Promise<void>
function file(code:string) {
  if(!/^[1-9]\d{0,19}$/.test(code)) throw Error('需要数字工号')
  return local('a2a',code+'.json')
}
// The HUD and the Vanish gateway run in different processes. Never replay a send
// or a write after entering the critical section, even if it fails with EEXIST.
async function peerLock<T>(code:string,run:()=>T|Promise<T>) {
  let entered=false
  for(let attempt=0;;attempt++){
    try {return await locked(file(code),()=>{entered=true;return run()})}
    catch(error){
      if(entered||(error as NodeJS.ErrnoException).code!=='EEXIST')throw error
      if(attempt>=12)throw Error('该协作仍在处理，操作未执行，请稍后重试')
      await delay(Math.min(20*2**attempt,150))
    }
  }
}
function load(code:string):Peer|undefined {
  const f=file(code)
  if(fs.existsSync(f)) return JSON.parse(fs.readFileSync(f,'utf8'))
}
function save(p:Peer) {
  const f=file(p.code)
  ;(fs.existsSync(f)?replace:create)(f,JSON.stringify(p)+'\n')
}
function list() {
  const dir=local('a2a')
  return fs.existsSync(dir)?fs.readdirSync(dir).filter(n=>/^\d+\.json$/.test(n))
    .map(n=>load(n.slice(0,-5))!).filter(p=>p && p.status!=='closed' && p.until>Date.now()):[]
}
function cardContent(path:string) {
  if(!/^projects\/[^/]+\/(?:[^/]+\/)?changes\/[^/]+\.md$/.test(path) || path.startsWith('projects/_global/'))
    throw Error('仅支持项目 changes 下已启用的卡片')
  const f=local(...path.split('/'))
  const stat=fs.lstatSync(f)
  if(!stat.isFile() || stat.size>128*1024) throw Error('卡片不可用')
  const {meta,body,front}=readProgress(f)
  if(meta.status!=='active'||meta.superseded_by) throw Error('卡片已失效')
  const title=redact(String(meta.title||'项目笔记')).split('\n')[0].slice(0,80)
  return {path,hash:createHash('sha256').update(front+body).digest('hex'),title,body}
}
export function card(path:string) {
  const {body,...meta}=cardContent(path)
  return {...meta,lines:cleanLines(body)}
}
export function catalog(filter='',include?:(path:string)=>boolean) {
  const entries=(parts:string[])=>{
    const dir=local(...parts)
    return fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).filter(d=>!d.isSymbolicLink()&&!d.name.startsWith('.')&&d.name!=='_global'):[]
  }
  const found: Array<Grant & {id:string,title:string,repo:string}>=[]
  for(const repo of entries(['projects']).filter(d=>d.isDirectory())) {
    const root=['projects',repo.name]
    for(const dir of [root,...entries(root).filter(d=>d.isDirectory()&&d.name!=='changes').map(d=>[...root,d.name])]) {
      for(const f of entries([...dir,'changes']).filter(d=>d.isFile()&&d.name.endsWith('.md'))) {
        try {
          const path=[...dir,'changes',f.name].join('/')
          if(include&&!include(path))continue
          const {title,hash}=cardContent(path)
          const id=createHash('sha256').update(path+hash).digest('hex').slice(0,10)
          if((repo.name+' '+title+' '+id).toLowerCase().includes(filter.toLowerCase()))
            found.push({title,path,hash,id,repo:repo.name})
        } catch { /* stale or invalid */ }
      }
    }
  }
  return found
}
function answer(p:Pick<Peer,"cards"|"focus">,q:string) {
  const notes=p.cards.flatMap(g=>{
    try {
      const {hash,title,lines}=card(g.path)
      return hash===g.hash?[{hash,title,lines}]:[]
    } catch {return []}
  })
  return selectContext(notes,q,p.focus)
}
// The HUD never receives owner, bot, conversation IDs, internal paths or event history.
function revision(p:Peer){
  return createHash('sha256').update(JSON.stringify([p.owner,p.bot,p.code,p.conv,p.until,p.status,p.cards,p.request,p.invitationId])).digest('hex')
}
export function collaboration(){
  return list().map(p=>({
    code:p.code,status:p.status,until:p.until,left:p.left,revision:revision(p),
    direct:p.request==='human',notes:p.cards.map(g=>{
      try {
        const c=card(g.path)
        if(g.hash===c.hash)return {title:c.title,valid:true}
      } catch {}
      return {title:'笔记已更改或失效',valid:false}
    })
  })).sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending')||a.until-b.until)
}
export function selected(ids:string[]){
  const distinct=[...new Set(ids)]
  if(!distinct.length||distinct.length>20)throw Error('请选择 1–20 张笔记')
  const rows=catalog()
  return distinct.map(id=>{
    const found=rows.filter(r=>r.id===id)
    if(found.length!==1)throw Error('选择的笔记有变动，请刷新后重新选择')
    const row=found[0],c=card(row.path)
    if(c.hash!==row.hash)throw Error('笔记已更新，请重新预览')
    return {...row,body:c.lines.join('\n')}
  })
}
function preview(rows:ReturnType<typeof selected>){
  return rows.map(({id,title,body,repo})=>({id,title,body,repo:redact(repo)}))
}
export async function a2a(action:string,code:string,paths:string[]=[],execute=false,expected?:string,question='') {
  // Local rehearsal has no peer identity, persistent state, permission or send callback.
  if(action==='preview'||action==='simulate'){
    if(code||expected||execute)throw Error('本机演练不接受工号或执行参数')
    const cards=selected(paths)
    if(action==='preview')return preview(cards)
    if(!question.trim()||question.length>512)throw Error('试问仅支持 1–512 字')
    return answer({cards},redact(question.trim())).result
  }
  if(action==='panel')return collaboration()
  if(action==='catalog')return catalog().map(({id,title,repo})=>({id,title,repo:redact(repo)}))

  if(action==='list') return list().map(({code,status,left,until,cards})=>({code,status,left,until,cards:cards.length}))
  return peerLock(code,()=>{
    const p=load(code)
    if(!p) throw Error('请先让同事向分身发起协作申请')
    if(expected!==undefined&&revision(p)!==expected)throw Error('申请已变更，请刷新')
    if(action==='review'||action==='grant'||action==='decline'){
      if(!expected||p.status==='closed'||p.until<=Date.now())throw Error('请刷新协作状态')
      if(action==='decline'){
        if(!execute)throw Error('撤销需确认')
        p.status='closed';delete p.focus;p.cards=[];save(p);return '已关闭'
      }
      if(p.status!=='pending')throw Error('申请已处理')
      const rows=selected(paths)
      if(action==='review')return preview(rows)
      if(!execute||p.request!=='human')throw Error('需要明确确认，协议握手请通过本人私聊')
      p.cards=rows.map(({path,hash})=>({path,hash}))
      p.status='active';save(p)
      return '已允许查询所选笔记，未向对方发消息'
    }
    if(action==='revoke') {p.status='closed';delete p.focus;p.cards=[];save(p);return '已撤销'}
    if(action!=='share'||!paths.length||paths.length>20||p.status!=='pending'||p.until<=Date.now())
      throw Error('需要有效的待确认申请及 1–20 张卡片')
    const cards=[...new Set(paths)].map(card)
    if(!execute) return cards.map(({title,lines})=>({title,body:lines.join('\n')}))
    p.cards=cards.map(({path,hash})=>({path,hash}))
    save(p)
    return '已选择 '+cards.length+' 张笔记，仍需在本人私聊中同意协作 '+code
  })
}
// true means handled, including deliberate silence. Never forward a peer request to a privileged session.
// Approval and the peer's first question arrive via different Vanish conversations.
const queues=new Map<string,Promise<boolean>>()
export async function receive(e:Event,send:Send):Promise<boolean> {
  const peer=e.owner===e.code?e.text.trim().match(/^(?:同意协作|拒绝协作|停止协作)\s+(\d+)/)?.[1]:e.code
  if(!peer) return handle(e,send)
  const run=(queues.get(peer)??Promise.resolve()).catch(()=>{}).then(()=>handle(e,send))
  queues.set(peer,run)
  try {return await run} finally {if(queues.get(peer)===run) queues.delete(peer)}
}
async function handle(e:Event,send:Send):Promise<boolean> {
  const text=e.text.trim(), mine=e.code===e.owner
  const cmd=mine && /^(同意协作|拒绝协作|停止协作)\s+(\d{1,20})(?:\s+([a-f0-9]{10}(?:[ ,，]+[a-f0-9]{10}){0,19}))?$/.exec(text)
  const same=(p:Peer)=>p.bot===e.bot && p.owner===e.owner
  if(mine && text==='协作申请') {
    const lines=list().filter(same).map(p=>p.code+' · '+(p.status==='active'?'已连接':'待确认')+' · '+p.cards.length+' 张')
    await send(e.code,e.conv,lines.join('\n')||'暂无协作申请')
    return true
  }
  if(mine && /^可共享笔记(?:\s|$)/.test(text)) {
    const rows=catalog(text.slice(5).trim())
    await send(e.code,e.conv,rows.slice(0,15).map(r=>r.id+' · '+r.repo+' · '+r.title).join('\n')+
      (rows.length?'\n同意协作 工号 笔记编号（可用空格分隔多个编号，授权所选整张笔记）'+(rows.length>15?'，可再加项目名或标题关键词筛选':''):'没有匹配的笔记'))
    return true
  }
  if(mine&&!cmd && /^(同意协作|拒绝协作|停止协作)/.test(text)) {
    await send(e.code,e.conv,'请发送「协作申请」查看工号，「可共享笔记 项目名」查看编号');return true
  }
  if(mine&&!cmd) return false
  const code=cmd?cmd[2]:e.code
  const inviting=!mine && [invite,'申请知识协作'].includes(text)
  if(!cmd&&!inviting&&!load(code)) return text.startsWith('⟦A2A⟧')
  const pending=await peerLock(code,async()=>{
    let p=load(code)
    if(p && (!same(p)||(!mine && p.conv!==e.conv))) return true
    if(p?.seen.includes(e.id)) return true
    if(inviting && (!p||p.status==='closed'||p.until<=Date.now())) {
      save({invitationId:randomUUID(),request:text===invite?'protocol':'human',owner:e.owner,bot:e.bot,code,conv:e.conv,status:'pending',until:Date.now()+86400000,
        left:20,seen:[...(p?.seen??[]).slice(-63),e.id],cards:[]})
      return true
    }
    if(!p) {if(cmd) await send(e.code,e.conv,'没有这条申请');return true}
    p.seen=[...p.seen.slice(-63),e.id]
    if((cmd && cmd[1]!=='同意协作')||text===close) {
      p.status='closed';delete p.focus;p.cards=[];save(p)
      if(cmd) await send(e.code,e.conv,'已关闭本地协作权限')
      return true
    }
    if(cmd) {
      if(cmd[3]) {
        const rows=catalog()
        const ids=[...new Set(cmd[3].split(/[ ,，]+/))]
        const chosen=rows.filter(r=>ids.includes(r.id))
        if(ids.some(id=>chosen.filter(r=>r.id===id).length!==1)) {
          await send(e.code,e.conv,'笔记编号无效或内容已变更，请重新选择');return true
        }
        p.cards=chosen.map(({path,hash})=>({path,hash}))
      }
      if(p.status!=='pending'||p.until<=Date.now()||!p.cards.length) {
        await send(e.code,e.conv,'请核对待确认申请并先选择可共享的笔记');return true
      }
      if(p.cards.some(g=>{try{return card(g.path).hash!==g.hash}catch{return true}})){
        await send(e.code,e.conv,'笔记已变更，请重新选择');return true
      }
      await send(code,p.conv,invite)
      p.status='active';save(p)
      await send(e.code,e.conv,'已确认 '+code+'，仅限选中的 '+p.cards.length+' 张笔记')
      return true
    }
    if(inviting||text.startsWith('⟦A2A⟧')||p.status!=='active'||p.until<=Date.now()||!p.left||!text) return true
    const question=redact(text).slice(0,512)
    const selection=answer(p,question)
    const previous=revision(p)
    p.focus=selection.focus
    p.left--;save(p)
    if(selection.allowModel&&process.env.MEMPOOL_A2A_MODEL){
      return {question,selection,previous}
    }
    await send(code,p.conv,selection.result)
    return true
  })
  if(typeof pending==='boolean')return pending
  // Do not block revocation on model latency. The reservation above prevents duplicate requests.
  const summary=await summarize(pending.question,pending.selection.selected)
  return peerLock(code,async()=>{
    const p=load(code)
    if(!p||p.status!=='active'||p.until<=Date.now()||revision(p)!==pending.previous)return true
    const valid=pending.selection.selected.every(n=>p.cards.some(g=>{
      try{return g.hash===n.hash&&card(g.path).hash===n.hash}catch{return false}
    }))
    if(valid)await send(code,p.conv,summary||pending.selection.result)
    return true
  })
}
