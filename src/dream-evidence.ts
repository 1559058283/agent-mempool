import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {cleanLines} from './evidence.js'
import {git,local,redact,workingRepo,type Repo} from './store.js'

export const digest=(s:string)=>createHash('sha256').update(s).digest('hex')
export const workspace=()=>fs.realpathSync(process.env.MEMPOOL_DREAM_WORKSPACE || path.join(os.homedir(),'Projects'))
export function dreamRepo(input:string) {
  const root=fs.realpathSync(path.resolve(workspace(),input))
  if(path.dirname(root)!==workspace()) throw Error('项目必须位于源码工作区内')
  const r=workingRepo(root)
  if(!r || fs.realpathSync(r.root)!==root) throw Error('请选择项目的 Git 根目录')
  return r
}
export type Evidence={archive_ref?:string,code_ref?:string,symbol?:string,source_hash?:string}
export function archives(r:Repo) {
  return [r.id,r.fullId].flatMap(id=>{
    const dir=local('archive',r.name,id)
    return fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).filter(f=>f.isFile()&&!f.name.startsWith('.')&&f.name.endsWith('.md'))
      .map(f=>'archive/'+r.name+'/'+id+'/'+f.name):[]
  }).sort()
}
export const signal=/不能|不要|禁止|不对|根因|bug\b|修复|监控|必须|回退|线上|纠正|不应|不得|root cause|must not|regression/i
export function highSignalWindows(lines:string[]) {
  const spans:{start:number,end:number}[]=[]
  for(let i=0;i<lines.length;i++) {
    if(!signal.test(lines[i])) continue
    const start=Math.max(1,i-1),end=Math.min(lines.length,i+3),last=spans.at(-1)
    if(last && start<=last.end+1 && end-last.start<14) last.end=Math.max(last.end,end)
    else spans.push({start,end})
  }
  return spans
}
export function archiveProof(ref:string) {
  const m=/^(archive\/[\p{L}\p{N}._-]+\/[a-f0-9]{12}(?:[a-f0-9]{52})?\/[\p{L}\p{N}._-]+\.md):L([1-9]\d*)(?:-L([1-9]\d*))?$/u.exec(ref)
  if(!m) throw Error('冷池证据必须是 archive/...md:L起-L止')
  return {rel:m[1],start:Number(m[2]),end:Number(m[3]??m[2])}
}
export function archiveStamp(rel:string) {
  const st=fs.lstatSync(local(...rel.split('/')))
  if(!st.isFile()) throw Error('无效归档')
  return st.size+':'+st.mtimeMs
}
export function archiveLines(rel:string) {return cleanLines(fs.readFileSync(local(...rel.split('/')),'utf8'))}
const sourceExt=/\.(?:java|kt|scala|swift|go|rs|py|tsx?|jsx?|mjs|cjs|cpp|cc|c|h|hpp|cs|rb|proto|vue|sql)$/i
const sensitive=/(?:^|\/)(?:\.|密码仓|[^/]*(?:password|credential|private[-_]?key|secret)[^/]*)/i
export function verifier(r:Repo) {
  // Index names only. Read a tracked source file only after containment and type checks.
  const paths=git('-C',r.root,'ls-files','-z').split('\0').filter(p=>sourceExt.test(p)&&!sensitive.test(p))
  const cache=new Map<string,string[]>()
  return (ref:string,symbol='',claim='')=>{
    const bad=(reason:string)=>({verified:false,reason,reference:ref,excerpt:'',source_hash:''})
    const match=/^([^:\n]+):([1-9]\d*)$/.exec(ref)
    if(!match || match[1].split('/').includes('..')) return bad('非法或非源码引用')
    const relative=path.isAbsolute(match[1])?path.relative(r.root,match[1]):match[1]
    if(relative.split('/').some(p=>!p||p.startsWith('.')) || sensitive.test(relative)) return bad('非法或非源码引用')
    const candidates=paths.includes(relative)?[relative]:path.isAbsolute(match[1])?[]:paths.filter(p=>p.endsWith('/'+relative))
    if(candidates.length!==1) return bad(candidates.length?'文件名有歧义':'无此已跟踪源码')
    const name=candidates[0],file=path.join(r.root,name)
    if(!fs.existsSync(file)||fs.realpathSync(file)!==file||!fs.statSync(file).isFile()||fs.statSync(file).size>4*1024*1024) return bad('文件缺失、链接或过大')
    if(!cache.has(name)) cache.set(name,fs.readFileSync(file,'utf8').split(/\r?\n/))
    const lines=cache.get(name)!,n=Number(match[2])
    if(n>lines.length || !lines[n-1].trim()) return bad('行号未命中源码')
    const nearby=lines.slice(Math.max(0,n-3),n+2).join('\n')
    const tokens=new Set(nearby.match(/[\w$]+/g))
    const inferred=(claim.match(/\b(?:[A-Za-z]+[A-Z][\w$]*|[A-Z]+\d[\w$]*)\b/g)??[])
    const matches=symbol?symbol.split('.').every(s=>tokens.has(s)):inferred.some(s=>tokens.has(s))
    if(!matches) return bad('目标行附近没有所述符号')
    return {verified:true,reference:name+':'+n,reason:'符号与附近源码一致',source_hash:digest(nearby),excerpt:redact(lines[n-1].trim()).slice(0,240)}
  }
}
export function verifyCodeEvidence(r:Repo,ref:string,symbol:string,claim='') {return verifier(r)(ref,symbol,claim)}
