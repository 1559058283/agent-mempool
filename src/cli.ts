#!/usr/bin/env node
const [, , command, action, remote, input]=process.argv
if(command==='hook') {
  try {await (await import('./hooks.js')).hook(action,remote,input)} catch { /* hooks never interrupt host operations */ }
} else if(command==='panel-activity'&&action==='--stdio') {
  const {createInterface}=await import('node:readline')
  const {usage}=await import('./usage.js')
  for await(const request of createInterface({input:process.stdin})) {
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
