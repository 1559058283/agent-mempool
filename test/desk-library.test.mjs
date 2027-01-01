import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'

test('desktop note list and lookup are local, skip superseded entries, and never read arbitrary paths',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'mempool-library-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,['dist/cli.js','desk-library',...args],{
    env:{...process.env,MEMPOOL_HOME:root},stdio:'pipe'
  }))
  assert.deepEqual(run('notes'),[])
  const dir=path.join(root,'projects','store','changes')
  fs.mkdirSync(dir,{recursive:true})
  const file=path.join(dir,'guide.md')
  const record=(body,status='active')=>fs.writeFileSync(file,'---\ntitle: Shipping\nstatus: '+status+'\n---\n# Note\n**'+body+'**')
  record('Checkpoint')
  const [item]=run('notes')
  assert.equal(item.repo,'store')
  assert.equal(item.path,undefined)
  assert.match(run('detail',item.id).body,/Checkpoint/)
  assert.throws(()=>run('detail',file))
  record('Changed')
  assert.throws(()=>run('detail',item.id))
  record('Retired','deprecated')
  assert.deepEqual(run('notes'),[])
  assert.equal(fs.existsSync(path.join(root,'workbench.enabled')),false)
})

test('desktop reading keeps formulas and code, separates explicit labels, and suggests no new facts',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'mempool-reading-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,['dist/cli.js','desk-library',...args],{
    env:{...process.env,MEMPOOL_HOME:root},stdio:'pipe'
  }))
  const dir=path.join(root,'projects','shop','changes')
  fs.mkdirSync(dir,{recursive:true})
  const read=body=>{
    fs.writeFileSync(path.join(dir,'check.md'),'---\ntitle: 重试规则\nstatus: active\n---\n'+body)
    const [item]=run('notes')
    return run('detail',item.id)
  }
  const result=read('# 重试规则\n## 结论\n**金额**等于单价 * 数量。保留 2 ** 3。\n\n**适用条件**：交易仍在处理中\n风险：重复扣款\n~~~sql\nSELECT * FROM demo;\n# comment\n~~~\n## 证据\n- 测试记录\n<ADDITIONAL_METADATA>hidden</ADDITIONAL_METADATA>')
  assert.match(result.body,/单价 \* 数量/)
  assert.match(result.body,/SELECT \* FROM demo;/)
  assert.doesNotMatch(JSON.stringify(result),/hidden/)
  assert.deepEqual(result.blocks,[
    {label:'结论',text:'金额等于单价 * 数量。保留 2 ** 3。'},
    {label:'适用条件',text:'交易仍在处理中'},
    {label:'风险',text:'重复扣款'},
    {code:true,label:'sql',text:'SELECT * FROM demo;\n# comment'},
    {label:'证据',text:'• 测试记录'}
  ])
  const literal=read('暂未确认。\\n后文\nhttps://example.com\n原式 '+String.fromCharCode(96)+'a*b'+String.fromCharCode(96)+'，不自动执行。')
  assert.match(literal.body,/a\*b/)
  assert.equal(literal.blocks[0].label,'')
  assert.equal(literal.blocks[0].text,literal.body)
  assert.equal(read('# 重试规则').body,'重试规则')
})
