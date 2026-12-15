import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'

const cli=process.argv[1]
const quote=(value:string)=>"'"+value.replaceAll("'","'\"'\"'")+"'"
const shellCommand=[process.execPath,cli].map(quote).join(' ')
// Launchers release the host before Node starts; fd 3 preserves piped hook input.
const background=(command:string)=>'( '+command+' <&3 3<&- >/dev/null 2>&1 & ) 3<&0'
function detach(args:string[],cwd=process.cwd()) {
  const child=spawn(process.execPath,[cli,...args],{cwd,detached:true,stdio:'ignore'})
  child.on('error',()=>{})
  child.unref()
}
async function scope() {
  const {repo,bound,project,scratch,branch,git}=await import('./store.js')
  const r=repo(),task=bound(r)
  const ref=branch()
  return {r,file:task?project(r,task):scratch(r),ref:ref==='DETACHED'?git('rev-parse','HEAD'):ref}
}
function hookInput() {
  return process.stdin.isTTY?'':fs.readFileSync(0,'utf8')
}
function claudeEvent(input:string) {
  const event=JSON.parse(input || '{}')
  if(typeof event.cwd==='string') process.chdir(event.cwd)
  return event
}
async function marker(input:string,save:boolean) {
  const event=claudeEvent(input)
  if(typeof event.session_id!=='string' || !event.transcript_path || typeof event.transcript_path!=='string') return
  const {local,replace}=await import('./store.js')
  const dir=local('claude-sessions')
  const file=local('claude-sessions',event.session_id+'.json')
  const current=await scope()
  const record=JSON.stringify([current.file,current.ref,event.transcript_path])
  if(save) {
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
    replace(file,record)
  } else if(fs.existsSync(file) && fs.readFileSync(file,'utf8')===record) {
    const {bound}=await import('./store.js')
    const {pack}=await import('./phase2.js')
    await pack(current.r,current.file,bound(current.r),{from:'claude',session:event.transcript_path})
  }
}

export async function hook(action:string,remote?:string,input?:string):Promise<void> {
  if(action==='pre-push') {
    const refs=hookInput()
    if(refs.trim() || !remote) detach(['hook','push-worker',remote || '',refs])
  }
  if(action==='push-worker') {
    const {git,bound,branch}=await import('./store.js')
    const {distill}=await import('./phase2.js')
    const {r,file}=await scope()
    if(!remote) {await distill(r,file,bound(r),{auto:true});return}
    for(const line of (input || '').trim().split('\n')) {
      const [ref,head,target,old]=line.trim().split(/\s+/)
      if(ref!=='refs/heads/'+branch() || !target?.startsWith('refs/heads/') || !/^[0-9a-f]{40,64}$/.test(head)) continue
      if(/^0+$/.test(head) || git('rev-parse',ref)!==head) continue
      // Use the ref supplied by Git; an older remote commit might not exist locally.
      let base:string|undefined
      if(/^[0-9a-f]{40,64}$/.test(old) && !/^0+$/.test(old)) {
        try {base=git('rev-parse','--verify',old+'^{commit}')} catch { /* use default base */ }
      }
      await distill(r,file,bound(r),{auto:true,head,base})
    }
  }
  if(action==='session-end') {
    if(!(await import('./control.js')).control().auto_pack_on_exit) return
    const input=hookInput()
    if(input.trim()) detach(['hook','session-worker',input])
  }
  if(action==='session-worker' && (await import('./control.js')).control().auto_pack_on_exit) await marker(remote || '',false)
  if(action==='user-prompt-submit') {
    const event=claudeEvent(hookInput())
    if(event.hook_event_name!=='UserPromptSubmit' || typeof event.cwd!=='string') return
    const {workingRepo}=await import('./store.js')
    const direct=await (await import('./direct.js')).readDirect('claude',event.session_id)
    const r=direct?undefined:workingRepo(event.cwd)
    const {consumeInjection}=await import('./inject.js')
    const additionalContext=direct || (r && await consumeInjection(r,{client:'claude',session_id:event.session_id}))
    if(additionalContext) console.log(JSON.stringify({hookSpecificOutput:{hookEventName:'UserPromptSubmit',additionalContext}}))
  }
  if(action==='session-start') {
    const settings=(await import('./control.js')).control()
    if(!settings.auto_inject && !settings.auto_pack_on_exit) return
    const input=hookInput()
    claudeEvent(input)
    if(settings.auto_pack_on_exit && input.trim()) await marker(input,true)
    if(!settings.auto_inject) return
    const boot=spawnSync(process.execPath,[cli,'boot'],{encoding:'utf8'})
    if(boot.status===0 && boot.stdout.trim()) {
      console.log(JSON.stringify({hookSpecificOutput:{hookEventName:'SessionStart',additionalContext:boot.stdout.trim()}}))
    }
  }
}

export async function install(opts:{'repo-git'?:boolean,claude?:boolean,settings?:string}) {
  const {git,repo,replace}=await import('./store.js')
  const selected=opts['repo-git'] || opts.claude
  if(opts['repo-git'] || !selected) {
    const r=repo()
    const file=path.resolve(r.root,git('rev-parse','--path-format=absolute','--git-path','hooks/pre-push'))
    const backup=file+'.agent-mempool-original'
    const mark='# managed by agent-mempool'
    fs.mkdirSync(path.dirname(file),{recursive:true})
    const existing=fs.lstatSync(file,{throwIfNoEntry:false})
    if(existing && !existing.isFile() && !existing.isSymbolicLink()) throw Error('pre-push 不是文件')
    if(!fs.existsSync(file) || !fs.readFileSync(file,'utf8').split('\n').includes(mark)) {
      // A hard link keeps the original executable, mode and symlink target intact.
      if(existing) fs.linkSync(file,backup)
      const wrapped=existing?`if [ -x ${quote(backup)} ]; then
  input=$(mktemp) || exec ${quote(backup)} "$@"
  trap 'rm -f "$input"' EXIT
  cat >"$input"
  ${quote(backup)} "$@" <"$input" || exit $?
  exec <"$input"
  ${background(shellCommand+' hook pre-push "$@"')}
  exit 0
fi
`:''
      try {
        replace(file,'#!/bin/sh\n'+mark+'\n'+wrapped+background(shellCommand+' hook pre-push "$@"')+'\nexit 0\n')
        fs.chmodSync(file,0o755)
      } catch(error) {
        if(existing) fs.renameSync(backup,file)
        throw error
      }
    }
  }
  if(opts.claude || !selected) {
    const file=path.resolve(opts.settings || path.join(process.env.CLAUDE_HOME || path.join(os.homedir(),'.claude'),'settings.json'))
    if (fs.lstatSync(file,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('请用 --settings 指定实际设置文件，避免替换符号链接')
    const settings=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}
    settings.hooks ??= {}
    for(const [event,action] of [['SessionStart','session-start'],['SessionEnd','session-end'],['UserPromptSubmit','user-prompt-submit']]) {
      const list=settings.hooks[event] ??= []
      const direct=shellCommand+' hook '+action
      const command=action==='session-end'?background(direct)+'; exit 0':direct
      if(!list.some((group:{hooks?:{command?:string}[]})=>group.hooks?.some(item=>item.command===command))) {
        list.push({hooks:[{type:'command',command}]})
      }
    }
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
    const next=JSON.stringify(settings,null,2)+'\n'
    JSON.parse(next)
    if(fs.existsSync(file) && fs.readFileSync(file,'utf8')===next) return '已安装所选 Hook'
    if(fs.existsSync(file)) {
      const backup=file+'.bak'
      fs.copyFileSync(file,fs.existsSync(backup)?backup+'.'+Date.now():backup,fs.constants.COPYFILE_EXCL)
    }
    replace(file,next)
  }
  return '已安装所选 Hook'
}
