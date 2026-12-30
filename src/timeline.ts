import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {localTranscripts,turn,type SessionSource} from './session-sources.js'
import {ignoredSessions,sessionKey} from './session-selection.js'
import {forbidden,userHome} from './agent-registry.js'
import {internalCodex} from './extract.js'
import {redactLocal} from './store.js'
import {indexedTitles} from './import-library.js'
import {toolLabel} from './tool-activity.js'

type State='ok'|'error'|'returned'|'running'|'unknown'
const targetID=Symbol('local child session')
type Item={id:string,client:string,session:string,time:number,kind:'chat'|'file'|'tool',title:string,detail:string,status?:State,duration?:number,handoff?:string,[targetID]?:string,branch?:Item[],omitted?:number,origin?:number,address?:string}
const week=7*86400000
const parse=(s:string)=>{try{return JSON.parse(s)}catch{return null}}
function compact(value:string,n=360){
  const s=redactLocal(value).replace(/\s+/g,' ').trim()
  return s.length>n?s.slice(0,n-1)+'…':s
}
function filename(raw:unknown) {
  if(typeof raw!=='string')return ''
  const target=/\/(?:T|tmp)\/tmp\.[\w.-]+\//.test(raw)?path.basename(raw):raw
  const parts=target.trim().split(/[/\\]/)
  if(parts.some(forbidden))return '敏感路径已隐藏'
  return compact(parts.slice(-3).join('/'),96)
}

// Never evaluate Codex's JS wrapper or display shell arguments, diffs, tool output or reasoning.
function action(name:string,args:any,raw:string) {
  let cmd=args?.cmd??args?.command??args?.CommandLine
  if(name==='exec'){
    const calls=[...new Set([...raw.matchAll(/\btools\.([A-Za-z0-9_]+)\s*\(/g)].map(m=>m[1]).filter(s=>!s.endsWith('report_progress')))]
    if(!calls.length&&raw.includes('report_progress'))return
    name=calls.length===1?calls[0]:'exec'
    if(name==='exec_command')cmd=raw.match(/\bcmd\s*:\s*["'\x60]([^"'\x60\n]{1,120})/)?.[1]
  }
  if(name==='call_mcp_tool'&&typeof args?.ToolName==='string')name=args.ToolName
  if(['Bash','exec_command','run_command'].includes(name)&&typeof cmd==='string')return shell(cmd)
  const target=filename(args?.file_path??args?.Path??args?.TargetFile)
  if(name==='apply_patch'){
    const paths=[...raw.matchAll(/(?:^|\n|\\n)\*\*\* (Update|Add|Delete) File: ([^\n\r\\\x60]+)/g)]
    const detail=paths.slice(0,12).map(m=>(m[1]==='Add'?'新增':m[1]==='Delete'?'删除':'修改')+'  '+filename(m[2]))
    if(paths.length>12)detail.push('另有 '+(paths.length-12)+' 个文件')
    return {kind:'file' as const,title:paths.length>1?'应用补丁 · '+paths.length+' 个文件':'应用补丁',detail:detail.join('\n')}
  }
  if(/^(?:Edit|Write|MultiEdit|NotebookEdit|write_file|edit_file|replace_file_content|multi_replace_file_content)$/.test(name)){
    return {kind:'file' as const,title:/^(Write|write_file)$/.test(name)?'写入文件':'编辑文件',detail:target||filename(args?.notebook_path)}
  }
  const labels:Record<string,string>={read_file:'读取文件',search_web:'搜索网页',agent_send:'发送交接',agent_inbox:'检查收件箱',write_stdin:'等待命令结果',Agent:'委派子任务',Task:'委派子任务'}
  const title=toolLabel(name==='run_command'?'Bash':name,cmd)
  if(!title)return
  const tool=/^[a-zA-Z0-9_.-]{1,90}$/.test(name)?compact(name.split('__').at(-1)!):''
  return {kind:'tool' as const,title:Object.hasOwn(labels,tool)?labels[tool]:title,detail:target||tool}
}
function changes(data:any){
  const files=Object.entries<any>(data??{})
  const lines=files.slice(0,12).map(([file,change])=>{
    const op=change?.move_path?'移动':change?.type==='add'?'新增':change?.type==='delete'?'删除':'修改'
    const diff=typeof change?.unified_diff==='string'?change.unified_diff:''
    const plus=diff.match(/^\+(?!\+\+ )/gm)?.length??0
    const minus=diff.match(/^-(?!-- )/gm)?.length??0
    return op+'  '+filename(file)+(change?.move_path?' → '+filename(change.move_path):'')+(plus+minus?'  +'+plus+' −'+minus:'')
  })
  if(files.length>12)lines.push('另有 '+(files.length-12)+' 个文件')
  return {kind:'file' as const,title:'文件变更 · '+files.length+' 个文件',detail:lines.join('\n')}
}

// A script can name a write target without ever executing it. Do not infer a successful edit.
function shell(command:string,parsed:any[]=[],output?:unknown){
  // Never link sessions by timestamp. Only use the CLI conversation ID or explicit resume target.
  const invocation=command.split('\n',1)[0].match(/(?:^|&&|;)\s*(?:\/[\w./-]+\/)?(agy|claude|codex)\s+([^\n;|&]+)/)
  if(invocation){
    const [,binary,args]=invocation
    const print=binary==='codex'?/^exec\b/.test(args):/(?:^|\s)(?:-p|--print|--prompt)(?:\s|=)/.test(args)
    if(print){
      const receipt=typeof output==='string'&&output.length<=65536?parse(output):null
      const flags=args.split(/(?:^|\s)(?:-p|--print|--prompt)(?:\s|=)/)[0]
      const resume=flags.match(/(?:^|\s)(?:--conversation|--resume|--session-id|-r|resume)[ =]+["']?([\da-f-]{36})\b/i)?.[1]
      const thread=binary==='codex'&&typeof output==='string'?parse(output.slice(0,2048).split('\n')[0]):null
      const id=binary==='agy'?receipt?.conversation_id:binary==='claude'?receipt?.session_id:thread?.type==='thread.started'?thread.thread_id:null
      const key=id??resume
      const ref=typeof key==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(key)&&(!resume||key===resume)?key:undefined
      const name=binary==='agy'?'Antigravity':binary==='claude'?'Claude Code':'Codex'
      return {kind:'tool' as const,title:'调用 '+name,detail:binary+' CLI'+(ref?' · '+ref.slice(-6):''),handoff:binary==='agy'?'antigravity':binary,[targetID]:ref}
    }
  }
  const files=new Set<string>()
  const add=(target:string)=>{
    if(/^[\p{L}\d@./ _-]+\.[\w-]{1,12}$/u.test(target))files.add(filename(target))
  }
  for(const m of command.matchAll(/(?:^|\n)\s*(?:cat\s*>>?\s*|(?:[\w.]+\.)?writeFileSync\(\s*)['"]?([^\s'"<,;)]+)/g))add(m[1])
  const variables=new Map<string,string>()
  for(const line of command.split('\n')){
    const binding=line.match(/^\s*(\w+)\s*=\s*Path\(['"]([^'"]+)['"]\)/)
    if(binding)variables.set(binding[1],binding[2])
    const write=line.match(/^\s*(?:Path\(['"]([^'"]+)['"]\)|(\w+))\.write_(?:text|bytes)\(/)
    if(write)add(write[1]??variables.get(write[2])??'')
  }
  if(files.size)return {kind:'file' as const,title:'脚本写入 · 待核实',detail:[...files].slice(0,12).join('\n')}
  const cmd=command.slice(0,4096).replace(/^(?:\s*(?:(?:export|cd|set|date|pwd)\b[^;&\n]*)(?:&&|;|\n))+/,'').trimStart()
    .replace(/^(?:\w+=[^\s;]+\s+)+/,'').replace(/^(?:\/[\w.-]+)+\//,'')
  const known=cmd.match(/^(git\s+(?:diff|status|show|log|branch|fetch|pull|push|add|commit|checkout|switch)|(?:npm|pnpm|yarn)\s+(?:run\s+)?(?:test|build|menubar:build)|node --test|swiftc|tsc|python3?|node|bash|sh|ls|rg|sed|grep|find|cat|head|tail|curl|sqlite3|wc|nl|date|mkdir|cp|mv|ps|pwd|du|df|stat|launchctl)\b/)?.[1]
  const labels:Record<string,string>={'git diff':'检查改动','git status':'查看工作区','git log':'查看提交','git show':'查看提交',
    head:'读取文件',tail:'读取文件',cat:'读取文件',nl:'查看文件',sed:'处理文本',wc:'统计文本',ls:'浏览目录',
    python3:'运行脚本',python:'运行脚本',node:'运行脚本',bash:'运行脚本',sh:'运行脚本',curl:'发送请求',sqlite3:'访问本地数据库',
    swiftc:'编译项目',tsc:'编译项目',ps:'检查进程',launchctl:'管理本机服务',df:'检查磁盘',du:'统计空间',mkdir:'创建目录',mv:'移动文件',cp:'复制文件'}
  const part=Array.isArray(parsed)?parsed.find(x=>x?.type==='read'||x?.type==='search'||x?.type==='list_files'):undefined
  const title=known&&labels[known]?labels[known]:known?.includes('build')?'编译项目':
    part?.type==='read'?'读取文件':part?.type==='search'?'检索代码':part?.type==='list_files'?'浏览目录':toolLabel('Bash',cmd)!
  const subject=known&&/^(head|tail|cat|nl|sed|wc)$/.test(known)?cmd.split(/[|;&\n]/,1)[0].trim().split(/\s+/).at(-1):''
  const file=subject&&/^[\w./-]+\.\w+$/.test(subject)?filename(subject):''
  return {kind:'tool' as const,title,detail:filename(part?.path)||file||known||'终端'}
}
function nativeAction(i:any){
  if(i?.type==='FileChange')return changes(i.changes)
  if(i?.type==='McpToolCall'&&typeof i.tool==='string')return action(i.tool,i.arguments,'')
  if(i?.type==='ImageView')return {kind:'tool' as const,title:'查看图片',detail:filename(i.path)}
  if(i?.type==='CommandExecution'){
    const cmd=Array.isArray(i.command)?i.command.at(-1):i.command
    return shell(typeof cmd==='string'?cmd:'',i.parsed_cmd,i.aggregated_output)
  }
}


function result(output:unknown):State {
  const s=typeof output==='string'?output:Array.isArray(output)?output[0]?.text:''
  if(typeof s!=='string')return 'returned'
  const value=s.startsWith('{')?parse(s):null
  const code=value?.metadata?.exit_code??value?.exit_code??s.match(/^(?:Process exited with code |Exit code: )(-?\d+)/m)?.[1]
  if(value?.isError===true||/^apply_patch verification failed|^failed to apply patch/i.test(s))return 'error'
  if(code!=null)return Number(code)===0?'ok':'error'
  if(/^Success\. Updated the following files/m.test(s))return 'ok'
  return 'returned'
}

function extract(src:SessionSource,head:any,rows:{offset:number,r:any}[],now:number,titles:Map<string,string>){
  const {client,file}=src
  const prefix=createHash('sha256').update(file).digest('hex').slice(0,16)
  const meta=client==='codex'?head?.payload:head
  if(client==='codex'&&(!head||head.type!=='session_meta'||internalCodex(meta)))return []
  const agy=client==='antigravity'
  const cli=agy&&file.startsWith(path.join(process.env.ANTIGRAVITY_CLI_HOME||path.join(userHome(),'.gemini','antigravity-cli'),'brain')+path.sep)
  const native=agy?file.split(path.sep).at(-4):client==='codex'?meta?.id:meta?.sessionId??meta?.session_id
  const address=typeof native==='string'?createHash('sha256').update(client+':'+native).digest('hex').slice(0,32):undefined
  const suffix=typeof native==='string'&&/^[\da-f-]{36}$/i.test(native)?native.slice(-6):prefix.slice(-6)
  const cwd=meta?.cwd??rows.find(({r})=>r?.cwd)?.r.cwd
  const project=typeof cwd==='string'?path.basename(cwd):''
  const topic=client==='codex'?titles.get(native):client==='claude'?rows.findLast(({r})=>r.type==='ai-title')?.r.aiTitle:undefined
  const session=agy?(cli?'CLI · ':'桌面 · ')+suffix:typeof topic==='string'&&topic.trim()?compact(topic,55):(project&&!forbidden(project)?compact(project,38)+' · ':'')+suffix
  const items:Item[]=[]
  const calls=new Map<string,Item>()
  let singleStep:number|undefined
  // New desktop rollouts also emit native events inside functions.exec wrappers.
  const wrappers=new Set<string>(),open=new Set<string>(),nativeIDs=new Set<string>()
  if(client==='codex')for(const {r} of rows){
    const p=r?.payload
    if(!p)continue
    if(r.type==='response_item'&&p.type==='custom_tool_call'&&p.name==='exec')open.add(p.call_id)
    if(r.type==='response_item'&&p.type==='custom_tool_call_output')open.delete(p.call_id)
    if(r.type==='event_msg'&&p.type==='item_completed'&&['CommandExecution','McpToolCall','FileChange','ImageView'].includes(p.item?.type)){
      if(p.item.id)nativeIDs.add(p.item.id)
      for(const id of open)wrappers.add(id)
    }
  }
  for(const {offset,r} of rows){
    if(!r||r.isSidechain||r.isMeta)continue
    const time=Date.parse(r.timestamp??r.created_at)
    if(!Number.isFinite(time)||time>now+60000)continue
    let seq=0
    const emit=(item:Pick<Item,'kind'|'title'|'detail'|'status'>)=>{
      const event:Item={address,id:prefix+'-'+offset+'-'+seq++,time,client,session,...item}
      items.push(event)
      return event
    }
    function chat(role:string,content:unknown,phase?:string){
      const t=turn(role,content)[0]
      if(!t)return
      const prompt=(role==='user'?t.text.split(/## My request:\s*/).at(-1)!.split(/<ADDITIONAL_METADATA/i)[0]:t.text).replace(/<\/?USER_REQUEST>/gi,'').trim()
      if(role==='assistant'&&/^::browser-complete\{[^\n]*\}$/.test(prompt))return
      if(!prompt||/^<(?:local-command|command-name|task-notification|turn_aborted|subagent_notification|user-prompt-submit-hook)/i.test(prompt))return
      emit({kind:'chat',title:role==='user'?(cli?'收到请求':'你'):phase==='commentary'?'进度更新':'回复',detail:compact(prompt)})
    }
    function call(id:unknown,name:unknown,args:any,raw:unknown=''){
      if(typeof name!=='string')return
      const a=action(name,args,typeof raw==='string'?raw:'')
      if(!a)return
      const item=emit({...a,status:id&&time<=now&&now-time<90000?'running':'unknown'})
      if(typeof id==='string')calls.set(id,item)
    }
    function finish(id:string,status:State){
      const item=calls.get(id)
      if(!item)return
      item.status=item.title==='脚本写入 · 待核实'&&status!=='error'?'unknown':status
      if(time>=item.time)item.duration=time-item.time
    }
    if(client==='codex'){
      const p=r.payload
      if(!p)continue
      if(r.type==='event_msg'&&p.type==='item_completed'){
        const i=p.item,a=nativeAction(i)
        if(!a)continue
        const bad=i.status==='failed'||i.status==='declined'||i.result?.isError===true||(typeof i.exit_code==='number'&&i.exit_code!==0)
        const status=bad?'error':a.title==='脚本写入 · 待核实'?'unknown':i.exit_code===0||i.status==='completed'?'ok':'returned'
        const item=emit({...a,status})
        if(Number.isFinite(p.started_at_ms)&&Number.isFinite(p.completed_at_ms)&&p.completed_at_ms>=p.started_at_ms){
          item.duration=p.completed_at_ms-p.started_at_ms
          if(p.started_at_ms>0&&p.started_at_ms<=time)item.time=p.started_at_ms
        }
        continue
      }
      if(wrappers.has(p.call_id)||nativeIDs.has(p.call_id))continue
      if(r.type==='event_msg'&&p.type==='patch_apply_end'){
        const item=calls.get(p.call_id)??emit(changes(p.changes))
        if(p.changes)Object.assign(item,changes(p.changes))
        item.status=p.success===true?'ok':p.success===false?'error':'returned'
        calls.delete(p.call_id)
      }
      if(r.type!=='response_item')continue
      if(p.type==='message')chat(p.role,p.content,p.phase)
      if(p.type==='function_call'||p.type==='custom_tool_call'){
        const args=typeof p.arguments==='string'?parse(p.arguments):p.arguments
        call(p.call_id,p.name,args,p.input??args?.patch)
      }
      if(p.type==='function_call_output'||p.type==='custom_tool_call_output')finish(p.call_id,result(p.output))
    }else if(client==='claude'&&['assistant','user'].includes(r.type)){
      const blocks=r.message?.content
      chat(r.type,blocks)
      if(Array.isArray(blocks))for(const b of blocks){
        if(b?.type==='tool_use')call(b.id,b.name,b.input)
        if(b?.type==='tool_result')finish(b.tool_use_id,b.is_error?'error':r.toolUseResult?.interrupted?'error':'ok')
      }
    }else if(client==='antigravity'){
      if(r.source==='USER_EXPLICIT'&&r.type==='USER_INPUT')chat('user',r.content)
      if(r.source==='MODEL'&&r.type==='PLANNER_RESPONSE'){
        chat('assistant',r.content)
        const tools=Array.isArray(r.tool_calls)?r.tool_calls:[]
        // agy omits call IDs. Only a single call followed by its next step is unambiguous.
        singleStep=tools.length===1&&!tools[0]?.id&&Number.isSafeInteger(r.step_index)?r.step_index+1:undefined
        for(const t of tools){
          const args={...t?.args}
          // agy CLI stores each argument as a JSON string; desktop builds may store plain text.
          for(const key of ['ToolName','CommandLine','Path','TargetFile','file_path']){
            const v=args[key]
            if(typeof v==='string'&&v.startsWith('"')&&v.endsWith('"'))args[key]=parse(v)??v
          }
          call(t?.id??(singleStep===undefined?undefined:'step-'+singleStep),t?.name,args)
        }
      }
      if(r.type==='GENERIC'&&r.source==='MODEL'&&singleStep!==undefined&&r.step_index===singleStep){
        const step='step-'+singleStep
        if(r.status==='ERROR'||r.status==='CANCELED'||r.error)finish(step,'error')
        else if(r.status==='DONE')finish(step,'returned')
        singleStep=undefined
      }
      if(r.source==='TOOL'&&r.tool_call_id)finish(r.tool_call_id,r.error?'error':'returned')
    }
  }
  return items.reverse()
}

// Read a bounded tail. The next cursor is a byte boundary, independent of later appends.
function page(src:SessionSource,before:number,focused:boolean,now:number,titles:Map<string,string>){
  const fd=fs.openSync(src.file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK)
  try{
    const st=fs.fstatSync(fd)
    if(!st.isFile()||st.nlink!==1||before>st.size)throw Error('会话不可用')
    let end=before||st.size
    const read=(pos:number,n:number)=>{
      const b=Buffer.alloc(n)
      return b.subarray(0,fs.readSync(fd,b,0,n,pos))
    }
    const size=focused?2*1024*1024:512*1024
    let start=Math.max(0,end-size),tail=read(start,end-start)
    // Oversized tool output can fill a page. Move back even when the only LF is at EOF.
    for(let i=0;start>0&&i<3;i++){
      const lf=tail.indexOf(10)
      if(lf>=0&&lf<tail.length-1)break
      if(!focused)return {items:[],next:start}
      end=start
      start=Math.max(0,end-size)
      tail=read(start,end-start)
    }
    const head=start?read(0,Math.min(end,512*1024)):tail
    const first=head.indexOf(10)
    const meta=parse(head.subarray(0,first<0?head.length:first).toString())
    let pos=start?tail.indexOf(10)+1:0
    if(start&&(pos===0||pos===tail.length))return {items:[],next:start}
    const rows:{offset:number,r:any}[]=[]
    while(pos<tail.length){
      let last=tail.indexOf(10,pos)
      if(last===-1)last=tail.length
      const r=parse(tail.subarray(pos,last).toString())
      if(r)rows.push({offset:start+pos,r})
      pos=last+1
    }
    const subset=focused?rows.slice(-480):rows
    const next=focused&&subset.length<rows.length?subset[0].offset:start?start+tail.indexOf(10)+1:0
    return {items:extract(src,meta,subset,now,titles),next:next<end?next:0}
  }finally{fs.closeSync(fd)}
}

export function timeline(file='-',before=0,now=Date.now(),watch=false,branches=false){
  if(!Number.isSafeInteger(before)||before<0)throw Error('无效游标')
  const ignored=ignoredSessions(),focused=file!=='-'
  const sources=localTranscripts(true,true,focused?file:undefined)
  const candidates=sources.filter(s=>focused?s.file===file:s.mtime>=now-week)
    .sort((a,b)=>b.mtime-a.mtime)
  const items:Item[]=[]
  let titles=new Map<string,string>()
  if(candidates.some(s=>s.client==='codex'))try{titles=indexedTitles()}catch{ /* Titles are optional. */ }
  const watchFiles:string[]=[]
  let next:number|undefined,truncated=false,loaded=0
  for(const src of candidates){
    if(loaded>=24){truncated=true;break}
    try{
      if(ignored.has(sessionKey(src.file)))continue
      let cursor=before
      const start=before||src.size
      // Branch-only browsing can step past large runs of ordinary tools without a full log scan.
      for(let i=0;i<(branches&&focused?12:1);i++){
        const batch=page(src,cursor,focused,now,titles)
        if(focused)next=batch.next||undefined
        else truncated ||= batch.next>0
        for(const item of batch.items){
          if((!focused&&item.time<now-week)||(branches&&!item.handoff))continue
          if(watch)item.origin=watchFiles.length
          items.push(item)
        }
        if(!batch.next||items.length>=8||start-batch.next>=16*1024*1024)break
        cursor=batch.next
      }
      if(watch)watchFiles.push(src.file)
      loaded++
    }catch{if(focused)throw Error('会话不可用');truncated=true}
  }
  items.sort((a,b)=>b.time-a.time)
  if(!focused&&items.length>480){items.length=480;truncated=true}
  attachBranches(items,focused?undefined:sources,ignored,now,titles,watch?watchFiles:undefined)
  return {items,next,truncated,unsupported:focused&&!loaded,watchFiles:watch?watchFiles:undefined}
}

// Only read discovered, allowed transcripts. A resume ID identifies a session, not a turn.
function attachBranches(items:Item[],sources:SessionSource[]|undefined,ignored:Set<string>,now:number,titles:Map<string,string>,watch?:string[]){
  const cache=new Map<string,Item[]>()
  let budget=160
  for(const item of items){
    const id=item[targetID]
    if(!id||!item.handoff||item.duration===undefined||budget<=0)continue
    const key=item.handoff+':'+id
    if(!cache.has(key)){
      if(cache.size>=8)continue
      // Only a real handoff needs discovery outside the selected session.
      sources??=localTranscripts(true,true)
      const candidates=sources.filter(s=>s.client===item.handoff&&(s.client==='antigravity'
        ?s.file.split(path.sep).at(-4)===id:path.basename(s.file).endsWith(id+'.jsonl')))
      if(candidates.length!==1)continue
      const src=candidates[0]
      try{
        if(ignored.has(sessionKey(src.file)))continue
        const address=createHash('sha256').update(key).digest('hex').slice(0,32)
        const child=page(src,0,true,now,titles).items.reverse()
        if(!child.length||child[0].address!==address||address===item.address)continue
        cache.set(key,child)
        if(watch&&!watch.includes(src.file))watch.push(src.file)
      }catch{continue}
    }
    const start=item.time-item.time%1000,end=item.time+item.duration
    const range=cache.get(key)!.filter(x=>x.time>=start&&x.time<=end)
    const requests=range.filter(x=>x.kind==='chat'&&(x.title==='收到请求'||x.title==='你'))
    if(requests.length!==1)continue
    const turn=range.slice(range.indexOf(requests[0]))
    const limit=Math.min(budget,40)
    if(limit<2)break
    item.branch=turn.length<=limit?turn:[turn[0],...turn.slice(1-limit)]
    item.omitted=turn.length-item.branch.length
    budget-=item.branch.length
  }
}
