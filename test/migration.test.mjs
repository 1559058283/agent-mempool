import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {once} from 'node:events'
import {execFileSync,spawn} from 'node:child_process'

test('full transcript migration uses isolated destinations and keeps the original',async t=>{
  const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'mem-migrate-')))
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  Object.assign(process.env,{MEMPOOL_DISCOVERY_HOME:tmp,MEMPOOL_HOME:path.join(tmp,'pool'),CODEX_HOME:path.join(tmp,'codex'),CLAUDE_HOME:path.join(tmp,'claude')})
  const {importSession}=await import('../dist/import-session.js')
  const {readSession}=await import('../dist/session-ir.js')
  const {sessionSources,markdownTurns}=await import('../dist/session-sources.js')
  const {cursorSources}=await import('../dist/cursor-sessions.js')
  const {consumeInjection}=await import('../dist/inject.js'),{workingRepo}=await import('../dist/store.js')
  const repo=path.join(tmp,'demo');fs.mkdirSync(repo)
  execFileSync('git',['init','-q',repo])
  const r=workingRepo(repo)
  const src=path.join(tmp,'export.md')
  function round(i,size) {
    return '**User**\nQ-'+i+' '+ '会'.repeat(size)+'\n<environment_context>PRIVATE-NOISE</environment_context>\n\n**Cursor**\nA-'+i+'\nCookie: hide-me\nBearer abc-hidden\n\n```md\n**User**\n    stays indented\n```\n'
  }
  const original=Array.from({length:13},(_,i)=>round(i,250)).join('\n')
  fs.writeFileSync(src,original)
  const send=(target,file=src)=>importSession(target,repo,[file],[]).then(JSON.parse)
  const expected=readSession(src,[],repo).turns
  assert.equal(expected.length,26);assert.match(expected.at(-1).text,/A-12/)
  assert.doesNotMatch(JSON.stringify(expected),/hide-me|abc-hidden|PRIVATE-NOISE/)
  for(const target of ['cursor','windsurf','trae','gemini','hermes','opencode']) {
    const out=await send(target)
    assert.equal(path.dirname(out.file),path.join(process.env.MEMPOOL_HOME,'exports',target))
    assert.deepEqual(markdownTurns(fs.readFileSync(out.file,'utf8')),expected)
  }
  for(const target of ['claude','codex']) {
    const out=await send(target)
    const rows=fs.readFileSync(out.file,'utf8').trim().split('\n').map(JSON.parse)
    if(target==='claude') {
      const dialog=rows.filter(row=>row.message)
      assert.equal(dialog.length,26)
      dialog.forEach((row,i)=>assert.equal(row.parentUuid,i?dialog[i-1].uuid:null))
    } else assert.equal(rows.filter(row=>row.type==='response_item').length,26)
    if(target==='codex') {
      fs.writeFileSync(path.join(process.env.CODEX_HOME,'session_index.jsonl'),JSON.stringify({id:out.sessionId,thread_name:'跨项目协作设计'})+'\n')
      const transferred=await send('claude',out.file)
      const records=fs.readFileSync(transferred.file,'utf8').trim().split('\n').map(JSON.parse)
      assert.equal(records.at(-1).customTitle,'[导入自 codex] 跨项目协作设计')
      const history=fs.readFileSync(path.join(process.env.CLAUDE_HOME,'history.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
      assert.equal(history.at(-1).display,records.at(-1).customTitle)
    }
    const loaded=readSession(out.file,sessionSources(true),repo).turns
    assert.equal(loaded.length,26);assert.equal(loaded.at(-1).text,expected.at(-1).text)
  }
  // Personal transfers must not inherit a repository from the source transcript.
  const projectSession=await send('codex')
  for(const target of ['codex','claude']) {
    for(const [scope,cwd] of [['personal',tmp],['project',repo]]) {
      const out=JSON.parse(await importSession(target,scope==='project'?repo:undefined,[projectSession.file],[],scope))
      const first=JSON.parse(fs.readFileSync(out.file,'utf8').split('\n')[0])
      assert.equal(target==='codex'?first.payload.cwd:first.cwd,cwd)
      assert.equal(out.turnCount,26)
    }
    await assert.rejects(importSession(target,repo,[src],[],'personal'),/不关联项目/)
    await assert.rejects(importSession(target,path.join(tmp,'missing'),[src],[],'project'),/项目不可用/)
  }
  await assert.rejects(importSession('antigravity',undefined,[src],[],'personal'),/不关联项目/)
  assert.equal(fs.readFileSync(src,'utf8'),original)
  const large=Array.from({length:45},(_,i)=>round(i,3000)).join('\n')
  fs.writeFileSync(src,large)
  const codex=await send('codex')
  const latest=readSession(codex.file,sessionSources(true),repo)
  assert.equal(latest.turns.length,80);assert.match(latest.turns[0].text,/Q-5 /)
  const claude=await send('claude')
  for(const out of [codex,claude]) {
    assert.equal(out.coverage,'原 45 个用户轮，已迁入最近 40 轮；省略 5 轮，共 10 条早期消息。')
    assert.equal(out.archivePath,path.resolve(process.env.MEMPOOL_HOME,out.archiveRef))
    const first=readSession(out.file,sessionSources(true),repo).turns[0].text
    assert.ok(first.startsWith(out.coverage))
    assert.ok(first.includes(out.archivePath));assert.ok(first.includes('memory_read 路径：'+out.archiveRef))
  }
  const personal=[]
  for(const target of ['codex','claude']) {
    const copy=JSON.parse(await importSession(target,undefined,[src],[],'personal'))
    assert.equal(copy.coverage,codex.coverage)
    assert.equal(readSession(copy.file,sessionSources(true),repo).turns.length,80)
    assert.equal(path.dirname(copy.archivePath),path.join(process.env.MEMPOOL_HOME,'archive','unscoped','cursor'))
    assert.equal(markdownTurns(fs.readFileSync(copy.archivePath,'utf8')).length,90)
    personal.push(copy.archivePath)
  }
  assert.equal(personal[0],personal[1])
  const ag=await send('antigravity')
  const tail=await consumeInjection(r,{client:'antigravity'})
  assert.ok(Buffer.byteLength(tail)<=16000);assert.match(tail,/A-44/);assert.doesNotMatch(tail,/�|Q-0 |abc-hidden/)
  assert.ok(tail.startsWith(ag.coverage));assert.ok(tail.includes(ag.archivePath));assert.ok(tail.endsWith(ag.archiveRef))
  const whole=markdownTurns(fs.readFileSync(path.join(process.env.MEMPOOL_HOME,ag.archiveRef),'utf8'))
  assert.equal(whole.length,90);assert.match(whole[0].text,/Q-0 /)
  assert.deepEqual(fs.readdirSync(repo),['.git'])

  const jwt='eyJabcdefghijklm.abcdefghijklm.abcdefghijklm'
  const secret='Cookie: sid=fixture-cookie\nBearer fixture-bearer\n'+jwt+'\nsk-fixture0123456789\n密码：fixture-pass 后文保留\nAPI Key：fixture-key\ntoken：fixture-token\n密码仓路径示例'
  for(const client of ['codex','claude']) {
    const dir=client==='codex'?path.join(process.env.CODEX_HOME,'sessions'):path.join(process.env.CLAUDE_HOME,'projects','sample')
    fs.mkdirSync(dir,{recursive:true})
    const file=path.join(dir,'raw-migration.jsonl')
    const body=secret+'\n'+ '正文'.repeat(60001)
    const row=client==='codex'?{type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:body}]}}:
      {type:'user',message:{role:'user',content:body}}
    fs.writeFileSync(file,JSON.stringify(row)+'\n')
    const delivered=await send(client==='codex'?'claude':'codex',file)
    assert.equal(delivered.coverage,'已迁入全部 1 条消息。')
    for(const output of [delivered.file,delivered.archivePath]) {
      const raw=fs.readFileSync(output,'utf8')
      assert.match(raw,/后文保留/);assert.match(raw,/密码仓路径示例/)
      assert.match(raw,/REDACTED/);assert.doesNotMatch(raw,/fixture-cookie|fixture-bearer|eyJabcdefghijklm|sk-fixture|fixture-pass|fixture-key|fixture-token/)
    }
  }
  assert.deepEqual(cursorSources(),[])
  const dir=path.join(tmp,'Library/Application Support/Cursor/User/globalStorage')
  fs.mkdirSync(dir,{recursive:true})
  const db=path.join(dir,'state.vscdb')
  execFileSync('sqlite3',[db],{input:`CREATE TABLE cursorDiskKV(key TEXT PRIMARY KEY,value TEXT);
    INSERT INTO cursorDiskKV VALUES('composerData:abc','{"name":"sample","fullConversationHeadersOnly":[{"bubbleId":"b"},{"bubbleId":"a"}]}'),
    ('bubbleId:abc:a','{"type":2,"text":"answer"}'),('bubbleId:abc:b','{"type":1,"text":"question"}');`})
  const before=fs.readFileSync(db),mtime=fs.statSync(db).mtimeMs
  const [source]=cursorSources();assert.equal(source.title,'sample')
  const out=await send('windsurf',source.file)
  assert.deepEqual(markdownTurns(fs.readFileSync(out.file,'utf8')).map(t=>t.text),['question','answer'])
  assert.deepEqual(fs.readFileSync(db),before);assert.equal(fs.statSync(db).mtimeMs,mtime)
  assert.deepEqual(fs.readdirSync(dir),['state.vscdb'])
  const locker=spawn('sqlite3',['-batch',db],{stdio:['pipe','pipe','pipe']})
  try {
    locker.stdin.write("BEGIN EXCLUSIVE;\n.print locked\n")
    await once(locker.stdout,'data')
    assert.deepEqual(cursorSources(),[])
  } finally {const ended=once(locker,'exit');locker.stdin.end('ROLLBACK;\n');await ended}
  fs.writeFileSync(db,'unsupported database')
  assert.deepEqual(cursorSources(),[])
})
