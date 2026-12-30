import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash, randomUUID} from 'node:crypto'
import {isNode,parse,parseDocument} from 'yaml'
import {execFileSync} from 'node:child_process'

export const home = path.resolve(process.env.MEMPOOL_HOME || path.join(os.homedir(), '.agent-mempool-community'))
export function key(value: string) {
  if (!/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,159}$/u.test(value)) throw Error('无效的任务号或项目名')
  return value
}
export function local(...parts: string[]) {
  let current = home
  for (const part of ['', ...parts]) {
    if (part) current = path.join(current, part==='_global' && current===path.join(home,'projects') ? part : key(part))
    if (fs.lstatSync(current,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('记忆路径含符号链接')
  }
  return current
}
export function create(file: string, value: string) {
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
  const tmp = file + '.' + randomUUID()
  fs.writeFileSync(tmp,value,{mode:0o600,flag:'wx'})
  try { fs.linkSync(tmp,file) } finally { fs.unlinkSync(tmp) }
}
export function replace(file: string, value: string) {
  const tmp = file + '.' + randomUUID()
  fs.writeFileSync(tmp,value,{mode:0o600,flag:'wx'})
  try { fs.renameSync(tmp,file) } finally { fs.rmSync(tmp,{force:true}) }
}
export function redact(text: string) {
  return text.replace(/-----BEGIN ([A-Z0-9 ]*PRIVATE KEY)-----[\s\S]*?(?:-----END \1-----|$)/g,
    block=>'[REDACTED PRIVATE KEY]'+(block.match(/\r?\n/g) || []).join(''))
    .replace(/(["'](?:cookie|set-cookie)["']\s*:\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/gi,'$1"[REDACTED]"')
    .replace(/\b(cookie|set-cookie)\s*:[^\r\n]*/gi,'$1: [REDACTED]')
    .replace(/\bBearer\s+[^\s"']+/gi,'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,'[REDACTED]')
    .replace(/((?:[a-z][a-z0-9+.-]*):\/\/[^\s/:@"']+:)(?:[^\s"'<>]+)@/gi,'$1[REDACTED]@')
    .replace(/(["']?(?:密码|口令|令牌|密钥|password|passwd|secret|(?<![a-z0-9])(?:access[_-]?|refresh[_-]?)?token|api[ _-]?key|access[_-]?key(?:[_-]?(?:id|secret))?|secret[_-]?key|(?<![a-z0-9])(?:ak|sk))["']?\s*[:：=]\s*)(?:"[^"]*"|'[^']*'|[^\s&,;]+)/gi,'$1[REDACTED]')
    .replace(/\b(?:sk-[\w-]{8,}|(?:AKIA|ASIA)[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[\w]{20,}|glpat-[\w-]{16,}|xox[baprs]-[\w-]{12,})\b/g,'[REDACTED]')
}
// Reuse the environment snapshot within a single panel refresh only.
export function localRedactor() {
  const secrets=Object.keys(process.env).filter(name=>/(?:_TOKEN|_API_KEY|_PASSWORD)$/.test(name))
    .map(name=>process.env[name]).filter((v):v is string=>!!v&&v.length>=8)
  return (text:string)=>{
    for(const value of secrets) text=text.replaceAll(value,'[REDACTED]')
    return redact(text)
  }
}
export function redactLocal(text:string) {
  return localRedactor()(text)
}
export function git(...args: string[]) {
  return execFileSync('git',['--no-optional-locks',...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trimEnd()
}
export function checkoutMarker(real:string){
  for(let dir=real;;dir=path.dirname(dir)){
    const git=path.join(dir,'.git')
    const info=fs.lstatSync(git,{throwIfNoEntry:false})
    if(info)return {dir,git,info}
    if(path.dirname(dir)===dir)return
  }
}
export function repo() {
  const file='agent-mempool-community.json'
  const paths=git('rev-parse','--show-toplevel','--path-format=absolute','--git-common-dir','--git-path',file).split(/\r?\n/)
  // A checkout path can itself contain a newline.
  const [root,common,pointer]=paths.length===3?paths:[
    git('rev-parse','--show-toplevel'),undefined,git('rev-parse','--path-format=absolute','--git-path',file)
  ] as const
  let origin = ''
  try { origin = git('remote','get-url','origin') } catch { /* local-only repo */ }
  const identity = origin ? origin.replace(/^(?:[a-z]+:\/\/)?(?:[^/@]+@)?/i,'').replace(/[:/]+/g,'/').replace(/\.git\/?$/,'') : fs.realpathSync(common??git('rev-parse','--path-format=absolute','--git-common-dir'))
  const name = key((origin ? path.basename(identity) : path.basename(path.dirname(identity))).replace(/\s+/gu,'-'))
  const fullId = createHash('sha256').update(identity).digest('hex')
  const id = fullId.slice(0, 12)
  return {root,name,id,fullId,pointer}
}
export type Repo = ReturnType<typeof repo>
export function workingRepo(cwd:string):Repo|undefined {
  const prev=process.cwd()
  try {
    if(!fs.statSync(cwd,{throwIfNoEntry:false})?.isDirectory()) return
    process.chdir(cwd)
    return repo()
  } catch {return} finally {process.chdir(prev)}
}
export function branch() {return git('branch','--show-current') || 'DETACHED'}
export function snapshot() {
  let head = '(尚无提交)'
  try { head=git('rev-parse','--short','HEAD') } catch { /* unborn branch */ }
  const stat = head === '(尚无提交)'
    ? [git('diff','--cached','--stat'),git('diff','--stat')].filter(Boolean).join('\n')
    : git('diff','HEAD','--stat')
  return redact([branch()+' @ '+head,git('status','--short').split('\n').slice(0,30).join('\n') || '工作区干净',stat.split('\n').slice(0,20).join('\n')].filter(Boolean).join('\n'))
}
function progressFile(tier: 'active' | 'scratch', r: Repo, name: string) {
  const current = local(tier,r.name,r.id,name)
  if (fs.existsSync(current)) return current
  const previous = local(tier,r.name,r.fullId,name)
  return fs.existsSync(previous) ? previous : current
}
export function project(r: Repo, task: string) {return progressFile('active',r,key(task)+'.md')}
export function bind(r: Repo,task: string) {
  if (!fs.existsSync(project(r,task))) throw Error('此任务尚未关联当前仓库')
  replace(r.pointer,JSON.stringify({task,repo:r.fullId,branch:branch()}))
}
export function scratch(r: Repo) {
  const ref = git('branch','--show-current') || git('rev-parse','HEAD')
  const id = createHash('sha256').update(JSON.stringify([fs.realpathSync(r.root),ref])).digest('hex')
  return progressFile('scratch',r,id+'.md')
}
export function bound(r: Repo): string | undefined {
  if (!fs.existsSync(r.pointer)) return undefined
  const p = JSON.parse(fs.readFileSync(r.pointer,'utf8'))
  if (p.repo!==r.fullId || p.branch!==branch()) throw Error('仓库或分支已变更，请重新绑定')
  return key(p.task)
}

export function readProgress(file:string) {
  const raw=fs.existsSync(file)?fs.readFileSync(file,'utf8'):''
  const front=/^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(raw)
  return {front:front?.[0] || '',meta:parse(front?.[1] || '') ?? {},body:raw.slice(front?.[0].length || 0)}
}
export async function locked<T>(file:string,run:()=>T|Promise<T>) {
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
  const lock=file+'.lock'
  const fd=fs.openSync(lock,'wx',0o600)
  try {return await run()} finally {fs.closeSync(fd);fs.unlinkSync(lock)}
}

// Read only the top-level settings needed by local consumers, leaving model settings uninterpreted.
export function localSettings() {
  const file=local('config.yaml')
  if(!fs.existsSync(file)) return {}
  const doc=parseDocument(fs.readFileSync(file,'utf8'))
  if(doc.errors.length) throw Error('config.yaml 格式无效')
  return Object.fromEntries(['control','injection','repo_whitelist','search'].map(key=>{
    const node=doc.get(key,true)
    return [key,isNode(node)?node.toJSON():undefined]
  }))
}
export function config() {
  const file=local('config.yaml')
  return fs.existsSync(file)?parse(fs.readFileSync(file,'utf8')) ?? {}:{}
}
export function workItem(r:Repo,requested?:string) {
  const task=requested===undefined?bound(r):key(requested)
  const file=task?project(r,task):scratch(r)
  if(requested && !fs.existsSync(file)) throw Error('此任务尚未关联当前仓库')
  return {task,file,label:task ?? '未绑定任务的本地交接'}
}
export async function checkpoint(r:Repo,file:string,label:string,done:string,open:string|undefined,next:string) {
  if(!done.trim() || !next.trim()) throw Error('请填写已验证事项和下一步')
  await locked(file,()=>{
    const body=['# '+r.name+' · '+label,new Date().toISOString(),'## 已验证',done,'## 待确认',open?.trim() || '未记录','## 下一步',next,'## 保存时的 Git 状态',snapshot()]
    replace(file,readProgress(file).front+redact(body.join('\n\n')+'\n'))
  })
  return '已保存 '+label+' / '+r.name
}
