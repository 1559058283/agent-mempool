#!/usr/bin/env node
import * as fs from 'node:fs'
import path from 'node:path'
import {parseArgs} from 'node:util'
import {bind,checkpoint,create,home,key,local,project,redact,repo,snapshot,workItem} from './store.js'
import {choose,searchReport,wakeup} from './recall.js'
import {stringify} from 'yaml'
const help = `mem init
mem desk-tasks list | add | rename|active|todo|done|trash|restore <id> <revision>  （新增或改名时从标准输入读标题）
mem desk-library notes | detail <id>
mem desk receipt <task> <run> <pipeline> <sha>  （从标准输入读取发布回执）
mem new <任务号> "<共享目标>"
mem bind <任务号> [--attach]   将已有任务关联到另一个项目时使用 --attach
mem unbind
mem panel-data [--repo <path>] [--all-agents] | mem control --set <key=true|false> | mem card-status <path> <status>
mem ignore | unignore --session <id|path>
mem inject --target-repo <repoPath> [--session <path>...] [--card <path>...] [--note <text>] [--target-session <id|path>]
mem inject-preview [--target-repo <repoPath>] [同 inject 参数]  只预览，用 inject --expected <digest> 确认
mem inject-clear --target-repo <repoPath>
mem archive-session --session <path> [--client <type>]
mem migrate-session --session <路径> --to <AI> [--repo <项目>] [--scope home|project|personal]
mem import-session --target <AI> [--repo <项目>] --session <路径> [--scope home|project|personal]
mem import-sessions --client <id> --session <path>... [--target-client <id> --target-repo <path>]
mem export [--out <path>] [--repo <path>]
mem dream auto [--min-sessions <N>]
mem dream prepare [--repo <path> | --all] | stage --file <proposals.json> | list | approve <id> | reject <id> [--reason <text>] | run [--min-sessions <n>]
mem a2a accept --target-repo <目录> --target-client <应用> （从标准输入接收已确认的上下文）
mem a2a preview | simulate --card <编号>... （试问从标准输入读取）
mem a2a panel | catalog | review <工号> --revision <版本> --card <编号>...
mem a2a list | share <工号> --card <相对路径>... [--execute] | revoke <工号>
mem mcp [--meter muse|grok] | mem xerj-config [--workspace <dir>]
mem pack [--from auto|codex|claude|antigravity|opencode|vanish] [--session <path>] [--archive] [--force] [--full]
mem distill [--base <branch>] [--auto]
mem install-hooks [--repo-git] [--claude] [--settings <path>]
mem checkpoint --done "已验证" --open "待确认" --next "下一步"
mem boot [--query <关键词>] | mem search <关键词> [--engine <名称>] [--strict] [--cold] [--json] | mem search-engines [--check] [--json] | mem status`
async function run() {
  const [cmd,...args] = process.argv.slice(2)
  if(cmd==='desk-library')return JSON.stringify((await import('./desk-library.js')).deskLibrary(args[0],args[1]))
  if(cmd==='desk-tasks'){
    const input=['add','rename'].includes(args[0])&&!process.stdin.isTTY?fs.readFileSync(0,'utf8'):''
    return JSON.stringify(await (await import('./desk-tasks.js')).deskTasks(args,input))
  }
  if(cmd==='desk'&&args[0]==='receipt'){
    if(!(await import('./workbench.js')).enabled()||process.stdin.isTTY)throw Error('请先开启工作台并通过标准输入提供回执')
    const raw=fs.readFileSync(0,'utf8')
    let body
    try{body=JSON.parse(raw)}catch{throw Error('回执格式无效')}
    return JSON.stringify(await (await import('./team.js')).teamReceipt(args.slice(1),body))
  }
  if(cmd==='desk')return JSON.stringify(await (await import('./workbench.js')).desk(args[0],args[1]))
  if(cmd==='timeline')return JSON.stringify((await import('./timeline.js')).timeline(args[0],Number(args[1]??0),Date.now(),['--watch','--branches'].includes(args[2]),args[2]==='--branches'))
  if(cmd==='search-history')return JSON.stringify(await (await import('./search-history.js')).searchHistory(args[0],args[0]?fs.readFileSync(0,'utf8'):undefined))
  if (!cmd || cmd==='--help') return help
  const {values,positionals} = parseArgs({args,allowPositionals:true,options:{
    check:{type:'boolean'},strict:{type:'boolean'},engine:{type:'string'},cold:{type:'boolean'},json:{type:'boolean'},
    file:{type:'string'},all:{type:'boolean'},reason:{type:'string'},'min-sessions':{type:'string'},repo:{type:'string'},client:{type:'string'},'all-agents':{type:'boolean'},out:{type:'string'},set:{type:'string',multiple:true},from:{type:'string'},session:{type:'string',multiple:true},'target-repo':{type:'string'},'target-session':{type:'string'},'target-client':{type:'string'},'archive-path':{type:'string',multiple:true},expected:{type:'string'},library:{type:'boolean'},card:{type:'string',multiple:true},note:{type:'string'},'show-ignored':{type:'boolean'},archive:{type:'boolean'},force:{type:'boolean'},full:{type:'boolean'},
    by:{type:'string'},task:{type:'string'},to:{type:'string'},question:{type:'string'},trace:{type:'string'},code:{type:'string'},excluded:{type:'string'},text:{type:'string'},
    live:{type:'boolean'},wiki:{type:'string'},suite:{type:'string'},'case-id':{type:'string'},'flow-id':{type:'string'},
    scope:{type:'string'},execute:{type:'boolean'},agent:{type:'string'},target:{type:'string'},prd:{type:'string'},'flow-repo':{type:'string',multiple:true},'dry-run':{type:'boolean'},approve:{type:'string'},revision:{type:'string'},input:{type:'string'},
    base:{type:'string'},auto:{type:'boolean'},head:{type:'string'},workspace:{type:'string'},
    'repo-git':{type:'boolean'},claude:{type:'boolean'},settings:{type:'string'},query:{type:'string'},attach:{type:'boolean'},done:{type:'string'},open:{type:'string'},next:{type:'string'}
  }})
  if(cmd==='search-engines') {
    if(values.check) {
      const rows=await (await import('./search/doctor.js')).diagnosis()
      const labels:Record<string,string>={disabled:'仅 BM25 模式',reachable:'健康检查通过，未查文档',passed:'样例命中',
        miss:'样例未命中',failed:'不可用，请检查安装',unreachable:'连接失败','not-probed':'已注册，未探测','http-error':'服务异常'}
      return values.json?JSON.stringify(rows):rows.map(x=>[x.name,labels[x.state],x.status,x.ms!=null?x.ms+' ms':''].filter(Boolean).join('  ')).join('\n')
    }
    const names=(await import('./search/registry.js')).searchEngines()
    return values.json?JSON.stringify(names):names.join('\n')
  }
  if(cmd==='colleague')return (await import('./colleagues.js')).colleague(positionals[0],positionals[1],values.card,values.engine)
  if(cmd==='peer')return (await import('./peer.js')).peer(positionals[0],values.card,values['target-repo'],values['target-client'],false,values['target-session'])
  if(cmd==='a2a') {
    if(process.env.MEMPOOL_COLLAB==='0')throw Error('协作插件已关闭')
    let question=''
    if(positionals[0]==='accept'){
      const client=values['target-client']
      if(!client||!['codex','claude','antigravity','hermes','opencode'].includes(client)||!values['target-repo']||process.stdin.isTTY)
        throw Error('请指定接收项目和应用，并从标准输入提供完整上下文')
      process.stdin.setEncoding('utf8')
      let raw=''
      for await(const chunk of process.stdin){
        raw+=chunk
        if(Buffer.byteLength(raw)>14000)throw Error('上下文过长，请按主题重新导出')
      }
      const {contextHeader}=await import('./a2a-context.js')
      const input=raw.trim().replaceAll('\r\n','\n')
      if(!input.startsWith(contextHeader+'\n')||!input.slice(contextHeader.length).trim())throw Error('请复制完整的协作上下文')
      return (await import('./inject.js')).inject(values['target-repo'],[],[],input,undefined,false,{client})
    }
    if(positionals[0]==='simulate'){
      if(process.stdin.isTTY)throw Error('请从标准输入提供试问文本')
      process.stdin.setEncoding('utf8')
      for await(const chunk of process.stdin){
        question+=chunk
        if(question.length>513)throw Error('问题太长')
      }
    }
    return JSON.stringify(await (await import('./a2a.js')).a2a(positionals[0],positionals[1],values.card,values.execute,values.revision,question.trim()),null,2)
  }
  if(cmd==='bookmark-suggest') return JSON.stringify(await (await import('./bookmarks.js')).suggestBookmarks())
  if(cmd==='bookmark-add') return (await import('./bookmarks.js')).saveBookmark(positionals[0]??'',positionals[1]??'')
  if(cmd==='panel-muse'&&process.env.MEMPOOL_MUSE!=='1') return JSON.stringify({state:'disabled',grok_state:(await import('./external-meter.js')).grokDesktop()})
  if(cmd==='panel-muse') return JSON.stringify({...await (await import('./muse-quota.js')).museQuota(),grok_state:(await import('./external-meter.js')).grokDesktop()})
  if(cmd==='panel-antigravity') return JSON.stringify(await (await import('./antigravity-quota.js')).antigravityQuota())
  if(cmd==='panel-activity') return JSON.stringify(await (await import('./usage.js')).usage())
  if(cmd==='personal')return JSON.stringify(await (await import('./personal.js')).personal(positionals[0],positionals[1],values.session?.[0],values.query))
  if(cmd==='dream') {
    const marker=['run','prepare','auto'].includes(positionals[0])?local('activity','dream-'+process.pid):undefined
    if(marker) create(marker,'')
    try {return JSON.stringify(await (await import('./dream.js')).dream(positionals,values),null,2)}
    finally {if(marker) fs.unlinkSync(marker)}
  }
  if(cmd==='discover-agents') return JSON.stringify((await (await import('./discover-agents.js')).discoverAgents()).map(app=>({...app,count:0,active:0,section:app.kind==='heuristic'?'candidate':'checking'})))
  if(cmd==='agent-candidate') return (await import('./discover-agents.js')).decideCandidate(positionals[1] ?? '',positionals[0] ?? '')
  if(cmd==='receive-injection') {
    if(!values.client||!['codex','antigravity','hermes','opencode'].includes(values.client)) throw Error('请选择接收应用')
    return await (await import('./inject.js')).consumeInjection(repo(),{client:values.client}) || '没有待领取的交接'
  }
  if(cmd==='memory-choices') return JSON.stringify((await import('./native-memory.js')).memoryChoices())
  if(cmd==='import-memory') return JSON.stringify(await (await import('./native-memory.js')).importNotes(values.target,values.repo,positionals))
  if(cmd==='migrate-session') return (await import('./import-session.js')).importSession(values.to,values.repo,values.session??[],[],values.scope)
  if(cmd==='import-session') return (await import('./import-session.js')).importSession(values.target,values.repo,values.session??[],values.card??[],values.scope)
  if(cmd==='import-sessions') return (await import('./import-library.js')).importSessions(values.client,values.session ?? [],values['target-repo'],values['target-client'])
  if(cmd!=='inject' && cmd!=='inject-preview' && (values.session?.length ?? 0)>1) throw Error('只允许一个 --session')
  const session=values.session?.[0]
  if(cmd==='inject'||cmd==='inject-preview'||cmd==='inject-clear') return (await import('./inject.js')).inject(values['target-repo'],values.session ?? [],values.card ?? [],values.note,values['target-session'],cmd==='inject-clear',{client:values['target-client'],archives:values['archive-path'],expected:values.expected,preview:cmd==='inject-preview'})
  if(cmd==='ignore'||cmd==='unignore') {
    const source=session && (await import('./session-sources.js')).findSession(session)
    if(!source) throw Error('找不到指定的本机会话')
    return (await import('./session-selection.js')).setIgnored(source.file,cmd==='ignore')
  }
  if (cmd==='init') {
    for(const dir of ['tasks','active','projects','archive']) fs.mkdirSync(local(dir),{recursive:true,mode:0o700})
    if (!fs.existsSync(local('config.yaml'))) create(local('config.yaml'),'injection:\n  max_tokens: 2500\n')
    return home
  }
  if(cmd==='install-hooks') return (await import('./hooks.js')).install(values)
  if(cmd==='xerj-config') return (await import('./xerj.js')).xerjConfig(values.workspace)
  if(cmd==='panel-data') {
    const data=await (await import('./panel.js')).panelData(values.repo,values['all-agents'],values['show-ignored'],values.library)
    if(!values['all-agents']) return JSON.stringify(data)
    return (await import('./panel.js')).panelJSON(data)
  }
  if(cmd==='archive-session') return (await import('./session-archive.js')).archiveSession(session,values.client)
  if(cmd==='control') return (await import('./control.js')).setControl(values.set ?? [])
  if(cmd==='card-status') return (await import('./panel.js')).cardStatus(positionals[0],positionals[1])
  if(cmd==='export') {
    const out=values.out && path.resolve(values.out)
    if(values.repo) process.chdir(values.repo)
    const r=repo()
    const body=redact('# 交接 · '+r.name+'\n\n'+await wakeup(r,workItem(r),values.query))
    if(!out) return body
    fs.writeFileSync(out,body+'\n',{flag:'wx',mode:0o600})
    return out
  }
  const r=repo()
  if (cmd==='new' || cmd==='bind') {
    const task=key(positionals[0] || '')
    const goal=local('tasks',task+'.md')
    const file=project(r,task)
    let pins:string[]=[]
    if (cmd==='new') {
      const title=positionals.slice(1).join(' ').trim()
      if (!title) throw Error('请提供需求目标')
      if (fs.existsSync(goal)) throw Error('需求已存在；使用 mem bind <任务号> --attach 关联项目')
      pins=await choose(r,title)
      create(goal,'# '+task+'\n\n'+redact(title)+'\n')
    }
    if (!fs.existsSync(goal)) throw Error('找不到需求 '+task)
    if ((cmd==='new' || values.attach) && !fs.existsSync(file)) {
      create(file,'---\n'+stringify({pinned_cards:pins})+'---\n# '+r.name+' · '+task+'\n\n尚无项目进度记录。\n')
    }
    bind(r,task)
    return '已绑定 '+r.name+' → '+task
  }
  if (cmd==='unbind') {
    fs.rmSync(r.pointer,{force:true})
    return '当前工作树已解除绑定，已有快照保留'
  }
  if (cmd==='search') {
    const result=await searchReport(r,positionals.join(' '),values.cold,5,values.engine,values.strict)
    if(values.json) return JSON.stringify(result)
    if(values.engine && result.fallback) console.error('检索已回退至 '+result.used)
    return result.hits.map(hit=>hit.title+' · '+hit.path+'\n'+hit.summary).join('\n') || '无匹配的项目决策卡'
  }
  const item=workItem(r)
  const {task,file,label}=item
  if (cmd==='pack' || cmd==='distill') {
    const phase=await import('./phase2.js')
    return phase[cmd](r,file,task,{...values,session})
  }
  if (cmd==='checkpoint') {
    const done=values.done?.trim(), next=values.next?.trim()
    if (!done || !next) throw Error('请填写 --done 和 --next；本次快照会替换上一份')
    return checkpoint(r,file,label,done,values.open,next)
  }
  if (cmd==='status') return [label,r.name,snapshot(),file].join('\n')
  if (cmd==='boot') return wakeup(r,item,values.query)
  throw Error(help)
}
try {console.log(await run())} catch (e) {
  const reason=(e as {joinReason?:string})?.joinReason
  if(reason && /^(TIMEOUT|REFUSED|WAIT|BUSY|STORE|CODE|HANDSHAKE)$/.test(reason)) console.log('FAILED '+reason)
  console.error(redact(e instanceof Error ? e.message : String(e)))
  process.exitCode=1
}
