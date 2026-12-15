import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url))
test('启动指纹、候选确认、脱敏导入与折叠分组',t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'radar-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  const pool=path.join(base,'.agent-mempool')
  const env={HOME:base,MEMPOOL_HOME:pool,MEMPOOL_DISCOVERY_HOME:base,PATH:process.env.PATH}
  const put=(rel,body)=>{
    const file=path.join(base,rel)
    fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,body)
    return file
  }
  const run=(...args)=>execFileSync(process.execPath,[cli,...args],{env,cwd:base,encoding:'utf8'}).trim()
  const panel=()=>JSON.parse(run('panel-data','--all-agents','--library'))
  const note=put('.hermes/memories/MEMORY.md','约定：按月归档。\nCookie: fake-private-cookie')
  const log=put('.hermes/sessions/test.json',JSON.stringify({messages:[{role:'system',content:'reserved-internal'},
    {role:'user',content:'检查进度 Bearer fake-private-value'},{role:'assistant',content:'已经检查。'}]}))
  put('.hermes/config.yaml','mcp_servers:\n  agent-mempool:\n    env:\n      API_KEY: fake-private-key\n')
  const chat=put('.deepseek-harness/sessions/chat.jsonl','{"role":"user","content":"继续 Bearer fake-private-chat"}\n')
  const memory=put('.pi-agent/memories/note.md','下次交接 Cookie: fake-private-note')
  for(const n of ['.env','auth.json','credentials.json','mytoken.json','topsecret.json']) put('.hermes/sessions/'+n,'{"role":"user","content":"forbidden-fixture"}')
  put('.ssh/sessions/chat.jsonl','{"role":"user","content":"forbidden-fixture"}')
  put('.almost/skills/dummy','x')
  put('.openclaw/skills/dummy','x')
  put('.custom/memories/work.md','项目指引')
  put('.custom/mcp.json','{"env":{"mcpServers":{"agent-mempool":{"key":"false-positive"}}}}')
  put('Applications/ChatGPT.app/Contents/Info.plist','')
  put('Applications/T3 Code (Beta).app/Contents/Info.plist','')
  put('Applications/Muse.app/Contents/Info.plist','')
  put('Applications/Grok Bot.app/Contents/Info.plist','')
  put('Applications/Cursor.app/Contents/Info.plist','')
  fs.chmodSync(put('.local/bin/copilot','#!/bin/sh'),0o755)
  put('.agent-mempool/agent-registry.local.json',JSON.stringify([{id:'custom',name:'Custom AI',category:'cli',dataDirs:['~/.custom'],memoryDirs:['.custom/memories'],mcpConfigPaths:['.custom/mcp.json']}]))
  fs.symlinkSync(path.join(base,'.hermes/sessions/auth.json'),path.join(base,'.hermes/sessions/sneaky.json'))
  fs.symlinkSync(path.join(base,'.ssh/sessions'),path.join(base,'.hermes/sessions/alias'))
  // Fail the subprocess itself if a denied file is opened, even when its content never reaches stdout.
  const guard=put('guard.cjs',[
    'const fs=require("node:fs"),path=require("node:path");',
    'for(const [obj,key] of [[fs,"openSync"],[fs,"readFileSync"],[fs.promises,"open"],[fs.promises,"readFile"]]){',
    ' const orig=obj[key];obj[key]=function(file,...args){if(typeof file==="string"&&file.startsWith(process.env.HOME+"/")&&',
    ' ["auth.json","credentials.json",".env","mytoken.json","topsecret.json","sneaky.json"].includes(path.basename(file)))process.exit(77);',
    ' return orig.call(this,file,...args)}};require("node:module").syncBuiltinESMExports()'
  ].join('\n'))
  env.NODE_OPTIONS='--require '+guard
  let data=panel()
  const app=id=>data.apps.find(a=>a.client===id)
  assert.equal(app('hermes').count,2);assert.equal(app('hermes').connected,true)
  assert.equal(app('custom').count,1);assert.equal(app('custom').connected,false)
  for(const id of ['openclaw','copilot','cursor','grok','muse','chatgpt','t3code']) assert.equal(app(id).section,'other')
  for(const id of ['pi-agent','deepseek-harness']) assert.equal(app(id).kind,'heuristic')
  assert.equal(app('almost'),undefined)
  assert.doesNotMatch(JSON.stringify(data),/fake-private|forbidden-fixture|reserved-internal|sneaky\.json/)
  for(const [id,file] of [['pi-agent',memory],['deepseek-harness',chat]]) {
    run('agent-candidate','add',id)
    data=panel()
    assert.equal(app(id).section,'available')
    assert.equal(JSON.parse(run('import-sessions','--client',id,'--session',file)).count,1)
  }
  assert.equal(JSON.parse(run('import-sessions','--client','hermes','--session',note,'--session',log)).count,2)
  data=panel()
  assert.equal(app('hermes').section,'other')
  for(const s of data.saved) {
    const body=fs.readFileSync(path.join(pool,s.path),'utf8')
    assert.match(body,/REDACTED/);assert.doesNotMatch(body,/fake-private|reserved-internal/)
  }
  put('.later/chats/sample.json','{"messages":[{"role":"assistant","content":"hello"}]}')
  run('agent-candidate','ignore','later')
  assert.ok(!panel().apps.some(a=>a.client==='later'))
})
