import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'

test('native memory preview, copies, index limits and typed import history', async t=>{
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'mem-notes-')))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  Object.assign(process.env,{MEMPOOL_HOME:path.join(root,'pool'),MEMPOOL_DISCOVERY_HOME:root,
    CLAUDE_HOME:path.join(root,'.claude'),HERMES_HOME:path.join(root,'.hermes'),MEMPOOL_XERJ_SYNC:'0'})
  const {memoryChoices,importNotes}=await import('../dist/native-memory.js')
  const {importHistory}=await import('../dist/import-library.js')
  const repo=path.join(root,'app')
  execFileSync('git',['init','-q',repo])
  const dir=path.join(root,'.hermes','memories')
  fs.mkdirSync(dir,{recursive:true})
  const note=path.join(dir,'routing.md'),raw='# Routing\nCookie: secret-probe\nBearer abc-test\nKeep diagrams.\n'
  fs.writeFileSync(note,raw)
  fs.symlinkSync(note,path.join(dir,'escape.md'))
  const preview=JSON.stringify(memoryChoices())
  assert.match(preview,/Keep diagrams/);assert.doesNotMatch(preview,/secret-probe|abc-test|escape.md/)
  await assert.rejects(importNotes('claude',repo,[path.join(dir,'escape.md')]))
  const target=path.join(process.env.CLAUDE_HOME,'projects',repo.replace(/[^a-zA-Z0-9]/g,'-'),'memory')
  fs.mkdirSync(target,{recursive:true})
  fs.writeFileSync(path.join(target,'routing.md'),'preserve original')
  const index=path.join(target,'MEMORY.md')
  fs.writeFileSync(index,'old index')
  assert.deepEqual(await importNotes('claude',repo,[note]),{count:1,skipped:0})
  const added=fs.readdirSync(target).find(n=>n.startsWith('routing-'))
  assert.ok(added);assert.equal(fs.readFileSync(path.join(target,'routing.md'),'utf8'),'preserve original')
  assert.doesNotMatch(fs.readFileSync(path.join(target,added),'utf8'),/secret-probe|abc-test/)
  const catalog=fs.readFileSync(index,'utf8')
  assert.ok(catalog.startsWith('old index\n'));assert.ok(catalog.includes('('+added+')'))
  assert.deepEqual(await importNotes('claude',repo,[note]),{count:0,skipped:1})
  assert.equal(fs.readFileSync(index,'utf8'),catalog)
  assert.deepEqual(await importNotes('shared',repo,[note]),{count:1,skipped:0})
  const warm=memoryChoices().find(n=>n.source==='mempool')
  assert.ok(warm);assert.equal(warm.title,'routing')
  assert.match(fs.readFileSync(path.join(path.dirname(warm.file),'../MEMORY_INDEX.md'),'utf8'),/routing/)
  const other=path.join(target,'other.md')
  fs.writeFileSync(other,'A second note')
  assert.deepEqual(await importNotes('hermes',repo,[other]),{count:1,skipped:0})
  assert.ok(importHistory().every(h=>h.kind==='memory'))
  assert.ok(importHistory().some(h=>h.source==='hermes'&&h.target==='claude'))
  const newNote=path.join(dir,'fresh.md')
  fs.writeFileSync(newNote,'fresh');fs.writeFileSync(index,'x\n'.repeat(200))
  const before=fs.readdirSync(target)
  await assert.rejects(importNotes('claude',repo,[newNote]),/200/)
  assert.deepEqual(fs.readdirSync(target),before)
  assert.equal(fs.readFileSync(note,'utf8'),raw)
})
