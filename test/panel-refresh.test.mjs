import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'

const temp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'hud-refresh-')))
test.after(()=>fs.rmSync(temp,{force:true,recursive:true}))
const workspace=path.join(temp,'work')
Object.assign(process.env,{HOME:temp,MEMPOOL_HOME:temp,MEMPOOL_WORKSPACE:workspace,
  MEMPOOL_DISCOVERY_HOME:temp,CODEX_HOME:temp,CLAUDE_HOME:temp,GIT_CONFIG_NOSYSTEM:'1'})
const {panelPreviews,panelData}=await import('../dist/panel.js')
const {panelResolver}=await import('../dist/panel-cache.js')
const {sessionKey}=await import('../dist/session-selection.js')

test('preview cache keys include client, reading mode, permissions and both database sidecars',t=>{
  const db=path.join(temp,'opencode.db')
  fs.writeFileSync(db,'first')
  const item={client:'opencode',file:db+'#ses_1',cwd:temp}
  let calls=0
  const get=panelPreviews(()=>({text:String(++calls)}))
  assert.equal(get(item).text,get(item).text)
  assert.equal(get({...item,cwd:'/changed'}).text,'2')
  fs.writeFileSync(db+'-wal','data')
  assert.equal(get(item).text,'3')
  fs.appendFileSync(db+'-wal','more')
  assert.equal(get(item).text,'4')
  fs.writeFileSync(db+'-shm','metadata')
  assert.equal(get(item).text,'5')
  const block=t.mock.method(fs,'accessSync',()=>{throw Object.assign(Error('denied'),{code:'EACCES'})})
  assert.throws(()=>get(item),{code:'EACCES'})
  block.mock.restore()
  fs.unlinkSync(db+'-wal')
  assert.equal(get(item).text,'6')
  fs.linkSync(db+'-shm',db+'-wal')
  assert.equal(get(item),undefined)
  fs.unlinkSync(db)
  assert.equal(get(item),undefined)
})

test('only stable, successful previews and native internal sessions are reusable',()=>{
  const file=path.join(temp,'notes.jsonl')
  fs.writeFileSync(file,'a')
  let calls=0
  const source={file,client:'codex'}
  const read=panelPreviews(s=>{
    calls++
    if(s.client==='other')return {text:'b'}
  })
  read(source);read(source)
  assert.equal(calls,1)
  fs.appendFileSync(file,'changed')
  read(source)
  assert.equal(calls,2)
  const imported={...source,generic:true}
  read(imported);read(imported)
  assert.equal(calls,4)
  assert.equal(read({...source,client:'other'}).text,'b')
  const race=panelPreviews(()=>{fs.appendFileSync(file,'!');return {text:String(++calls)}})
  assert.notEqual(race(source).text,race(source).text)
})

test('config edits, hidden sessions and withdrawn cards stay live on warm library refresh',async()=>{
  const repo=path.join(workspace,'app'),nested=path.join(repo,'subdir')
  fs.mkdirSync(nested,{recursive:true})
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{stdio:'pipe'})
  git('init','-q')
  const file=path.join(temp,'sessions','one.jsonl')
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,[{type:'session_meta',payload:{cwd:nested,id:'test-1'}},
    {type:'response_item',payload:{type:'message',role:'user',content:'测试知识库刷新，确认撤回后不展示'}}].map(row=>JSON.stringify(row)).join('\n'))
  const resolve=panelResolver(),preview=panelPreviews()
  const load=()=>panelData(repo,false,false,true,resolve,preview)
  for(const id of ['alias-a','alias-b']){
    git('config','--local','mempool.knowledgeAlias',id)
    const dir=path.join(temp,'projects',id,'changes')
    fs.mkdirSync(dir,{recursive:true})
    fs.writeFileSync(path.join(dir,'note.md'),'---\nstatus: active\ntitle: '+id+'\n---\n')
    assert.equal(resolve(repo),resolve(nested))
    const a=await load()
    assert.equal(a.repos[0].cards[0].title,id)
    assert.equal(a.sessions.length,1)
  }
  fs.writeFileSync(path.join(temp,'ignored-sessions.json'),JSON.stringify([sessionKey(file)]))
  fs.unlinkSync(path.join(temp,'projects','alias-b','changes','note.md'))
  const b=await load()
  assert.equal(b.repos[0].cards.length,0)
  assert.equal(b.sessions.length,0)
})


test('OpenCode refresh sees a committed WAL edit without a database timestamp change',async t=>{
  const sqlite=process.getBuiltinModule?.('node:sqlite')
  if(!sqlite) return t.skip('fixture needs built-in SQLite')
  try {execFileSync('sqlite3',['-version'],{stdio:'ignore'})} catch {return t.skip('sqlite3 unavailable')}
  const file=path.join(temp,'online','opencode.db')
  fs.mkdirSync(path.dirname(file))
  const db=new sqlite.DatabaseSync(file)
  t.after(()=>db.close())
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
    CREATE TABLE message(id TEXT,session_id TEXT,data TEXT,time_created INTEGER);
    CREATE TABLE part(id TEXT,message_id TEXT,data TEXT,time_created INTEGER);
    INSERT INTO message VALUES('a','ses_demo','{"role":"user"}',1);
    INSERT INTO part VALUES('b','a','{"type":"text","text":"修改之前的提问"}',2);`)
  const source={client:'opencode',file:file+'#ses_demo',mtime:1,size:0}
  const stat=fs.statSync(file)
  const get=panelPreviews()
  const original=get(source)
  assert.equal(original.text,'修改之前的提问')
  assert.equal(get(source),original)
  db.exec(`BEGIN; UPDATE part SET data='{"type":"text","text":"更新之后的提问"}';`)
  assert.equal(get(source).text,original.text)
  db.exec('COMMIT')
  assert.equal(fs.statSync(file).mtimeMs,stat.mtimeMs)
  assert.equal(get(source).text,'更新之后的提问')
})

test('OpenCode batch preserves single-session order, limits, redaction and isolation',async t=>{
  try {execFileSync('sqlite3',['-version'],{stdio:'ignore'})} catch {return t.skip('sqlite3 unavailable')}
  const {sessionContent,openCodePreviews}=await import('../dist/session-sources.js')
  const dir=process.env.OPENCODE_DATA_HOME=path.join(temp,'batch')
  fs.mkdirSync(dir)
  const file=path.join(dir,'opencode.db')
  const sql=['CREATE TABLE message(id TEXT,session_id TEXT,data TEXT,time_created INTEGER)',
    'CREATE TABLE part(id TEXT,message_id TEXT,data TEXT,time_created INTEGER)']
  const rows=['two','one','empty'].map(s=>({file:file+'#ses_'+s,client:'opencode',size:0,mtime:1}))
  for(const id of ['one','two']) for(let i=13;i>0;i--){
    sql.push(`INSERT INTO message VALUES('${id}${i}','ses_${id}','{"role":"user"}',${i})`)
    sql.push(`INSERT INTO part VALUES('b','${id}${i}','{"type":"text","text":"后半段"}',2)`)
    sql.push(`INSERT INTO part VALUES('a','${id}${i}','{"type":"text","text":"${id}。第 ${i} 次 Bearer test-only-key"}',1)`)
  }
  execFileSync('sqlite3',[file,sql.join(';')])
  const batch=openCodePreviews(rows)
  assert.deepEqual(batch,rows.map(s=>sessionContent(s,true)))
  assert.equal(batch[1].turns.length,6)
  assert.match(batch[0].turns[0].text,/two。第 1 次/)
  assert.throws(()=>openCodePreviews([{...rows[0],file:rows[0].file+"'"}]))
  assert.throws(()=>openCodePreviews([{...rows[0],file:dir+'/extra.db#ses_1'}]))
  const preview=panelPreviews()
  preview.preload(rows)
  const warm=rows.map(s=>preview(s))
  assert.doesNotMatch(JSON.stringify(warm),/test-only-key/)
  assert.deepEqual(warm,rows.map(s=>panelPreviews()(s)))
})

test('previews terminate early without changing JSONL or UTF-8 semantics',async()=>{
  const {records,sessionContent}=await import('../dist/session-sources.js')
  const data=['{','',JSON.stringify({type:'session_meta',payload:{id:'有效🙂'}}),
    JSON.stringify({type:'response_item',payload:{type:'message',role:'user',content:'这是一个测试问题'}}),
    JSON.stringify({type:'response_item',payload:{type:'message',role:'assistant',content:'这是测试回复'}}),'{"partial":'].join('\r\n')
  assert.deepEqual([...records(data)],[...records(Buffer.from(data))])
  assert.equal([...records(Buffer.from(data))].length,3)
  const file=path.join(temp,'lazy.jsonl')
  fs.writeFileSync(file,data)
  const source={client:'codex',file}
  const preview=sessionContent(source,true)
  assert.equal(preview.id,'有效🙂')
  assert.deepEqual(preview.turns.map(t=>t.text),['这是一个测试问题','这是测试回复'])
  fs.writeFileSync(file,JSON.stringify({type:'session_meta',payload:{source:{subagent:'review'}}})+'\n'+data)
  assert.equal(sessionContent(source,true),undefined)
})

test('Git paths agree with separate rev-parse calls in a linked worktree and local checkout',async t=>{
  const {workingRepo}=await import('../dist/store.js')
  const local=path.join(temp,'localrepo')
  const linked=path.join(temp,'linked')
  const git=(cwd,...args)=>execFileSync('git',['-C',cwd,...args],{encoding:'utf8',stdio:'pipe'}).trimEnd()
  fs.mkdirSync(local)
  git(local,'init','-q')
  git(local,'-c','user.name=Test','-c','user.email=t@example.invalid','-c','commit.gpgsign=false','commit','-q','--allow-empty','-m','init')
  git(local,'worktree','add','--detach',linked,'HEAD')
  const cwd=path.join(linked,'sub')
  fs.mkdirSync(cwd)
  const check=dir=>{
    const repo=workingRepo(dir)
    assert.equal(repo.root,git(dir,'rev-parse','--show-toplevel'))
    assert.equal(repo.pointer,git(dir,'rev-parse','--path-format=absolute','--git-path','agent-mempool-community.json'))
    return repo
  }
  const root=check(local),copy=check(cwd)
  assert.equal(root.fullId,copy.fullId)
  assert.notEqual(root.pointer,copy.pointer)
  git(local,'remote','add','origin','https://example.invalid/group/project.git')
  assert.equal(check(cwd).name,'project')
  if(process.platform!=='win32'){
    const other=path.join(temp,'line\nbreak','nested')
    fs.mkdirSync(other,{recursive:true})
    git(other,'init','-q')
    assert.equal(check(other).name,'nested')
  }
})

test('interactive status can pass a library frame, with ordered fallback and one set of totals',async t=>{
  const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'streams-')))
  t.after(()=>fs.rmSync(home,{force:true,recursive:true}))
  const pool=path.join(home,'pool')
  fs.mkdirSync(pool)
  const dir=path.join(home,'.codex','sessions')
  fs.mkdirSync(dir,{recursive:true})
  const stamp=new Date().toISOString()
  fs.writeFileSync(path.join(dir,'only.jsonl'),[
    {type:'session_meta',payload:{id:'only'}},
    {type:'response_item',payload:{type:'message',role:'user',content:'test preview'}},
    {type:'event_msg',payload:{type:'token_count',info:{total_token_usage:{output_tokens:57}}}}
  ].map(row=>JSON.stringify({timestamp:stamp,...row})).join('\n')+'\n')
  const env={HOME:home,PATH:process.env.PATH,MEMPOOL_HOME:pool,MEMPOOL_DISCOVERY_HOME:home}
  const cli=path.resolve('dist/cli.js')
  const run=(...args)=>{
    fs.writeFileSync(path.join(pool,'agy-quota.json'),JSON.stringify({at:Date.now(),rows:[{id:'gemini-5h',window:'5h',remaining_fraction:1}]}))
    const output=execFileSync(process.execPath,[cli,'panel-activity','--stdio',...args],{
      env,cwd:home,encoding:'utf8',input:'library\nrefresh\nlibrary\nrefresh\n',timeout:30000
    })
    return output.trim().split('\n').map(line=>{
      const isLibrary=line.startsWith('library\t')
      const value=JSON.parse(isLibrary?line.slice(8):line)
      assert.equal(value.today_usage.codex.output,57)
      if(isLibrary)assert.deepEqual(value.sessions.map(s=>s.session_id),['only'])
      return isLibrary?'lib':'meter'
    })
  }
  assert.deepEqual(run(),['lib','meter','lib','meter'])
  const interactive=run('--interactive')
  assert.equal(interactive[0],'meter')
  assert.deepEqual(interactive.sort(),['lib','lib','meter','meter'])
})


test('bad library settings fail one frame and recover on the same connection',{timeout:30000},async t=>{
  const {spawn}=await import('node:child_process')
  const {once}=await import('node:events')
  const {createInterface}=await import('node:readline')
  const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'hud-retry-')))
  t.after(()=>fs.rmSync(home,{force:true,recursive:true}))
  const config=path.join(home,'config.yaml')
  fs.writeFileSync(config,'repo_whitelist: invalid\n')
  fs.writeFileSync(path.join(home,'agy-quota.json'),JSON.stringify({at:Date.now(),rows:[{id:'gemini-5h',window:'5h',remaining_fraction:1}]}))
  const env={HOME:home,PATH:process.env.PATH,MEMPOOL_HOME:home,MEMPOOL_DISCOVERY_HOME:home}
  const child=spawn(process.execPath,[path.resolve('dist/cli.js'),'panel-activity','--stdio','--interactive'],{cwd:home,env})
  const stop=once(child,'exit')
  t.after(()=>child.kill())
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  child.stdin.write('library\n')
  assert.equal((await lines.next()).value,'library\tnull')
  fs.writeFileSync(config,'repo_whitelist: []\n')
  child.stdin.end('refresh\nlibrary\n')
  assert.ok(JSON.parse((await lines.next()).value).compact)
  const result=(await lines.next()).value
  assert.ok(result.startsWith('library\t'))
  assert.deepEqual(JSON.parse(result.slice(8)).sessions,[])
  assert.equal((await stop)[0],0)
})
