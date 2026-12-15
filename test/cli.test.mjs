import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {redact} from '../dist/store.js'
const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url))
function setup(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'mempool-test-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const home=path.join(root,'memory')
  function run(cwd,bin,args,ok=true) {
    const p=spawnSync(bin,args,{cwd,encoding:'utf8',env:{...process.env,MEMPOOL_HOME:home}})
    if(ok) assert.equal(p.status,0,p.stderr)
    else assert.notEqual(p.status,0)
    return ok?p.stdout:p.stderr
  }
  function repo(name,origin) {
    const dir=path.join(root,name)
    fs.mkdirSync(dir)
    run(dir,'git',['init','-q','-b','main'])
    run(dir,'git',['-c','user.name=test','-c','user.email=t@example.invalid','commit','--allow-empty','-qm','initial'])
    if(origin) run(dir,'git',['remote','add','origin',origin])
    return dir
  }
  const mem=(cwd,args,ok)=>run(cwd,process.execPath,[cli,...args],ok)
  mem(root,['init'])
  return {root,home,run,repo,mem}
}
test('全局书签跨仓可检索，交接独立导出且保护已有文件',t=>{
  const {root,home,repo,mem}=setup(t)
  const play=repo('play'),web=repo('web')
  const global=path.join(home,'projects','_global')
  fs.mkdirSync(global)
  fs.writeFileSync(path.join(global,'bookmarks.md'),'# 全局书签\n\n星图观测台 https://example.invalid/observatory')
  for(const cwd of [play,web]) assert.match(mem(cwd,['search','星图观测台']),/projects\/_global\/bookmarks\.md/)
  mem(web,['checkpoint','--done','已自测 password=example-test-value','--next','复查结果'])
  const out=path.join(root,'handoff.md')
  mem(play,['export','--repo',web,'--out',out])
  const body=fs.readFileSync(out,'utf8')
  assert.match(body,/交接 · web/)
  assert.match(body,/复查结果/)
  assert.doesNotMatch(body,/example-test-value/)
  assert.match(mem(play,['export','--repo',web,'--out',out],false),/EEXIST/)
  assert.equal(fs.readFileSync(out,'utf8'),body)
})
test('跨项目共享目标、显式关联、分仓交接，分支切换后重新绑定',t=>{
  const {repo,mem,run}=setup(t)
  const play=repo('play'),web=repo('web')
  mem(play,['new','EXAMPLE-1','共享需求'])
  mem(play,['checkpoint','--done','Play 已自测','--next','交给测试'])
  assert.match(mem(web,['bind','EXAMPLE-1'],false),/尚未关联/)
  mem(web,['bind','EXAMPLE-1','--attach'])
  const webBoot=mem(web,['boot'])
  assert.match(webBoot,/共享需求/)
  assert.doesNotMatch(webBoot,/Play 已自测/)
  assert.match(mem(play,['boot']),/交给测试/)
  run(play,'git',['switch','-qc','other'])
  assert.match(mem(play,['boot'],false),/重新绑定/)
})
test('两个同名远端隔离，linked worktree 有独立指针',t=>{
  const {root,repo,mem,run}=setup(t)
  const a=repo('a','git@lab.example:group1/play.git'),b=repo('b','https://lab.example/group2/play.git')
  mem(a,['new','T-1','one'])
  assert.match(mem(b,['bind','T-1'],false),/尚未关联/)
  const wt=path.join(root,'wt')
  run(a,'git',['worktree','add','-qb','feature',wt])
  mem(wt,['new','T-2','two'])
  assert.match(mem(wt,['status']),/^T-2/)
  assert.match(mem(a,['status']),/^T-1/)
})
test('脱敏覆盖常见认证字段',()=>{
  for(const value of ['Bearer my-secret','Cookie: x=my-secret','AK=my-secret','SK=my-secret','mongodb://u:my-secret@host','jdbc:mysql://u:my-secret@host','"password":"my-secret"']) {
    assert.doesNotMatch(redact(value),/my-secret/)
    assert.match(redact(value),/REDACTED/)
  }
})
test('20 张长卡，中文检索，剔除废弃卡和冷池，遵守估算预算',t=>{
  const {home,repo,mem}=setup(t)
  const cwd=repo('play')
  mem(cwd,['new','J-1','权益'])
  const id=fs.readdirSync(path.join(home,'active/play'))[0]
  const dir=path.join(home,'projects/play',id,'changes')
  fs.mkdirSync(dir,{recursive:true})
  const names=[]
  for(let i=0;i<20;i++) {
    const name='card-'+i+'.md';names.push(name)
    fs.writeFileSync(path.join(dir,name),'---\nstatus: '+(i===0?'deprecated':'active')+'\ntitle: 免费权益\n---\n'+(i===0?'废弃证据':'已验证约定')+'权益'.repeat(800))
  }
  fs.writeFileSync(path.join(home,'active/play',id,'J-1.md'),'---\npinned_cards: '+JSON.stringify(names)+'\n---\n下一步')
  fs.writeFileSync(path.join(home,'archive','private.md'),'冷池独有内容')
  fs.writeFileSync(path.join(home,'config.yaml'),'injection:\n  max_tokens: 400')
  const text=mem(cwd,['boot','--query','权益']).trimEnd()
  assert.match(text,/已验证约定/)
  assert.doesNotMatch(text,/废弃证据|冷池独有内容/)
  assert.ok([...text].reduce((n,c)=>n+(c.charCodeAt(0)<128?.25:1.5),0)<=400)
  assert.match(mem(cwd,['search','免费权益']),/已验证约定/)
})
test('路径越界、软链和重复创建不会覆盖原文件',t=>{
  const {home,root,repo,mem}=setup(t)
  const cwd=repo('play')
  mem(cwd,['new','../oops','x'],false)
  mem(cwd,['new','T','原目标'])
  mem(cwd,['new','T','覆盖'],false)
  assert.match(mem(cwd,['boot']),/原目标/)
  fs.symlinkSync(root,path.join(home,'tasks','linked.md'))
  assert.match(mem(cwd,['bind','linked','--attach'],false),/符号链接/)
})
test('无任务号首次交接，按工作树和分支隔离，无需初始化',t=>{
  const {home,repo,mem,run}=setup(t)
  const cwd=repo('play')
  fs.rmSync(home,{recursive:true})
  assert.match(mem(cwd,['boot']),/尚无本地交接记录/)
  assert.equal(fs.existsSync(home),false)
  mem(cwd,['checkpoint','--done','验证本地读写','--next','新会话继续'])
  assert.match(mem(cwd,['boot']),/新会话继续/)
  run(cwd,'git',['switch','-qc','other'])
  assert.doesNotMatch(mem(cwd,['boot']),/新会话继续/)
  run(cwd,'git',['switch','-q','main'])
  assert.match(mem(cwd,['boot']),/新会话继续/)
  assert.equal(fs.existsSync(path.join(cwd,'.git','agent-mempool-community.json')),false)
})
test('脱敏保留正常字段以及带空格的引号凭证',()=>{
  const fields='task: JIRA-888, mask=1, break: true'
  assert.equal(redact(fields),fields)
  assert.equal(redact('cloud_ak=private'),'cloud_ak=[REDACTED]')
  assert.equal(redact('{"sk": "two words"}'),'{"sk": [REDACTED]}')
})
test('CRLF 快照保留固定卡；解绑保留任务和工作区',t=>{
  const {repo,mem,run}=setup(t)
  const cwd=repo('play')
  mem(cwd,['new','T-1','目标'])
  const file=mem(cwd,['status']).trim().split('\n').at(-1)
  fs.writeFileSync(file,'---\r\npinned_cards: [one.md]\r\n---\r\n旧进度')
  fs.writeFileSync(path.join(cwd,'edit.txt'),'added\n')
  run(cwd,'git',['add','edit.txt'])
  mem(cwd,['checkpoint','--done','已复核','--next','测试'])
  assert.match(fs.readFileSync(file,'utf8'),/pinned_cards: \[one.md\]\r\n/)
  assert.match(mem(cwd,['boot']),/edit\.txt +\|/)
  mem(cwd,['unbind'])
  assert.equal(fs.existsSync(path.join(cwd,'.git','agent-mempool-community.json')),false)
  assert.match(mem(cwd,['boot']),/尚无本地交接/)
  mem(cwd,['bind','T-1'])
  assert.match(mem(cwd,['boot']),/已复核/)
})
test('不同远端通过显式别名共享规则，同时保留旧目录和任务隔离',t=>{
  const {home,repo,mem,run}=setup(t)
  const a=repo('aa','ssh://git@host:2222/group/play.git'),b=repo('bb','https://host/group/play.git')
  mem(a,['new','A1','工作'])
  const id=fs.readdirSync(path.join(home,'active/play'))[0]
  const old=path.join(home,'projects/play',id,'changes')
  fs.mkdirSync(old,{recursive:true})
  fs.writeFileSync(path.join(old,'old.md'),'---\nstatus: active\n---\n旧决策')
  const shared=path.join(home,'projects/team-play')
  fs.mkdirSync(shared)
  fs.writeFileSync(path.join(shared,'RULES.md'),'团队规则')
  for(const cwd of [a,b]){
    run(cwd,'git',['config','--local','mempool.knowledgeAlias','team-play'])
    assert.match(mem(cwd,['boot']),/团队规则/)
  }
  assert.match(mem(a,['search','旧决策']),/old.md/)
  mem(b,['bind','A1'],false)
})
test('旧 64 位目录仍可读取，新快照使用 12 位目录',t=>{
  const {home,repo,mem}=setup(t)
  const cwd=repo('play','https://host/group/play.git')
  mem(cwd,['new','T-1','原目标'])
  mem(cwd,['checkpoint','--done','原进度','--next','继续'])
  const id=createHash('sha256').update('host/group/play').digest('hex')
  const dir=path.join(home,'active','play')
  assert.deepEqual(fs.readdirSync(dir),[id.slice(0,12)])
  fs.renameSync(path.join(dir,id.slice(0,12)),path.join(dir,id))
  assert.match(mem(cwd,['boot']),/原进度/)
  mem(cwd,['new','T-2','新目标'])
  assert.ok(fs.existsSync(path.join(dir,id.slice(0,12),'T-2.md')))
})
test('Git diff 统计最多 20 行，干净时省略',t=>{
  const {repo,mem,run}=setup(t)
  const cwd=repo('play')
  assert.doesNotMatch(mem(cwd,['status']),/insertion|\|/)
  for(let i=0;i<25;i++) fs.writeFileSync(path.join(cwd,'diff-'+i+'.txt'),'added\n')
  run(cwd,'git',['add','.'])
  const status=mem(cwd,['status'])
  assert.equal(status.split('\n').filter(line=>/diff-\d+\.txt +\|/.test(line)).length,20)
})
