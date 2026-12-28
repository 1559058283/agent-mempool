#!/usr/bin/env node
const [, , command, action, remote, input]=process.argv
// A per-peer subset must never replace the owner's full SAG2 index.
if(command==='colleague' && (action==='desktop'||action==='serve'))process.env.MEMPOOL_SAG2_CACHE='off'
if(command==='skill-shelf'){
  try{console.log(JSON.stringify(await (await import('./skill-shelf.js')).skillShelf(action,remote)))}
  catch{console.error('请检查来源、目录权限或同名安装。未执行团队脚本。');process.exitCode=1}
}else if(command==='hook') {
  try {await (await import('./hooks.js')).hook(action,remote,input)} catch { /* hooks never interrupt host operations */ }
} else if(command==='panel-activity'&&action==='--stdio') {
  const {createInterface}=await import('node:readline')
  const {usage}=await import('./usage.js')
  let library:Promise<()=>Promise<string>>|undefined
  const load=async()=>{
    const {panelResolver}=await import('./panel-cache.js')
    const {panelPreviews,panelData,panelJSON}=await import('./panel.js')
    const resolve=panelResolver(),read=panelPreviews()
    return async()=>panelJSON(await panelData(undefined,true,true,true,resolve,read))
  }
  for await(const request of createInterface({input:process.stdin})) {
    if(request==='library'){
      try {console.log('library\t'+await (await (library??=load()))())}
      catch {library=undefined;console.log('library\tnull')}
      continue
    }
    if(request!=='refresh') continue
    try {console.log(JSON.stringify(await usage()))} catch {console.log('null')}
  }
} else if(command==='mcp') {
  if(action==='--meter'?process.argv.length!==5:remote!==undefined) throw Error('MCP 模式参数不正确')
  const stop=!action&&process.env.MEMPOOL_SAG2_REUSE!=='0'?(await import('./search/registry.js')).enableSessionReuse():undefined
  try {await (await import('./mcp.js')).serve(action)} finally {stop?.()}
} else {
  await import('./commands.js')
}
