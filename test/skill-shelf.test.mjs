import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

test('团队 Skill 预览、脱敏、按需启停、旧安装保护及链接拒绝',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'shelf-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url))
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,[cli,'skill-shelf',...args],{env:{HOME:home,MEMPOOL_HOME:path.join(home,'data')},stdio:'pipe'}))
  run('on','mempool-peer')
  assert.match(fs.readFileSync(path.join(home,'.codex/skills/mempool-peer/SKILL.md'),'utf8'),/不以协作开关/)
  run('off','mempool-peer')
  const src=path.join(home,'team'),folder=path.join(src,'demo')
  fs.mkdirSync(folder,{recursive:true})
  fs.writeFileSync(path.join(folder,'SKILL.md'),'---\nname: demo\ndescription: "read logs Bearer testCredential12345"\n---\n')
  fs.writeFileSync(path.join(folder,'.env'),'ignored')
  const paths=['.codex','.claude'].map(x=>path.join(home,x,'skills','demo'))
  const info=run('import',src)
  assert.equal(info.added,1);assert.equal(info.rows.find(r=>r.name==='demo').state,'off')
  assert.ok(!JSON.stringify(info).includes('testCredential'))
  assert.equal(run('import',src).added,0)
  assert.ok(!paths.some(p=>fs.existsSync(p)))
  assert.equal(run('on','demo').rows.find(r=>r.name==='demo').state,'on')
  for(const p of paths){assert.ok(fs.existsSync(path.join(p,'SKILL.md')));assert.ok(!fs.existsSync(path.join(p,'.env')))}
  run('off','demo')
  assert.ok(!paths.some(p=>fs.lstatSync(p,{throwIfNoEntry:false})))
  fs.mkdirSync(paths[0])
  assert.equal(run('list').rows.find(r=>r.name==='demo').state,'external')
  assert.throws(()=>run('on','demo'));assert.throws(()=>run('off','demo'))
  assert.ok(fs.existsSync(paths[0]))
  assert.throws(()=>run('on','../demo'));assert.throws(()=>run('import','https://private@example.invalid/tool'))
  const bad=path.join(src,'bad')
  fs.mkdirSync(bad);fs.writeFileSync(path.join(bad,'SKILL.md'),'---\nname: bad\ndescription: demo\n---\n')
  fs.symlinkSync(home,path.join(bad,'link'));assert.throws(()=>run('import',src))
  assert.deepEqual(run('list').rows.map(r=>r.name),['mempool-peer','demo'])
  fs.unlinkSync(path.join(bad,'link'))
  fs.writeFileSync(path.join(home,'data/team-skills.json'),JSON.stringify([{name:'bad',detail:'example',source:'local',folder:src}]))
  assert.equal(run('list').rows.find(r=>r.name==='bad').state,'off')
  assert.ok(!fs.existsSync(path.join(home,'data/skill-shelf/bad')))
  assert.equal(run('on','bad').rows.find(r=>r.name==='bad').state,'on')
  run('off','bad')
  assert.ok(!fs.existsSync(path.join(home,'.codex/skills/bad')))
  assert.ok(fs.existsSync(path.join(bad,'SKILL.md')))
})

test('组合开关 · 缺少依赖回滚，已有组件不删除',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'group-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url))
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,[cli,'skill-shelf',...args],{env:{HOME:home,MEMPOOL_HOME:path.join(home,'data')},stdio:'pipe'}))
  const group=()=>run('list').rows.find(r=>r.name==='sample')
  const folder=path.join(home,'pkg')
  const add=n=>{
    fs.mkdirSync(path.join(folder,n),{recursive:true})
    fs.writeFileSync(path.join(folder,n,'SKILL.md'),'---\nname: '+n+'\ndescription: example\n---\n')
  }
  fs.mkdirSync(path.join(home,'data'))
  fs.writeFileSync(path.join(home,'data/team-skills.json'),JSON.stringify([{name:'sample',also:['companion'],detail:'two tools',source:'local',folder}]))
  const root=path.join(home,'.codex/skills')
  add('sample')
  assert.throws(()=>run('on','sample'))
  assert.ok(!fs.existsSync(path.join(root,'sample')))
  add('companion')
  run('on','sample')
  assert.equal(group().state,'on')
  assert.ok(!run('list').rows.some(x=>x.name==='companion'))
  for(const name of ['sample','companion'])assert.ok(fs.lstatSync(path.join(root,name)).isSymbolicLink())
  run('off','sample')
  assert.deepEqual(fs.readdirSync(root),[])
  fs.mkdirSync(path.join(root,'sample'))
  run('on','sample')
  assert.equal(group().state,'on')
  run('off','sample')
  assert.deepEqual(fs.readdirSync(root),['sample'])
})

test('Archery 只传两个独立环境标识，拒绝路径、混用和额外凭据',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'shelf-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url))
  const options=[['alpha','beta'],['a','a'],['../escape','b']].map(([test,prod],i)=>({
    name:'fixture'+i+'-archery-query',detail:'query',source:'local',folder:home,archery:{test,prod,password:'fixture-do-not-pass'}
  }))
  fs.writeFileSync(path.join(home,'team-skills.json'),JSON.stringify(options))
  const result=execFileSync(process.execPath,[cli,'skill-shelf','list'],{env:{HOME:home,MEMPOOL_HOME:home},encoding:'utf8'})
  assert.ok(!result.includes('fixture-do-not-pass'))
  assert.deepEqual(JSON.parse(result).rows.filter(r=>r.archery).map(r=>r.archery),[{test:'alpha',prod:'beta'}])
})

test('按需下载加密 Skill，拒绝篡改和越界，组合安装失败回滚，离线复用',async t=>{
  const {randomBytes,createHash,createCipheriv}=await import('node:crypto')
  const {gzipSync}=await import('node:zlib')
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'skill-download-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const cli=fileURLToPath(new URL('../dist/cli.js',import.meta.url))
  const pre=path.join(home,'fetch.mjs')
  fs.writeFileSync(pre,`import cp from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import fs from 'node:fs'
cp.execFileSync=(cmd,args)=>{
 if(cmd!=='/usr/bin/curl')throw Error()
 const name=new URL(args.at(-1)).pathname.split('/').pop()
 fs.appendFileSync(process.env.HOME+'/calls',name+'\\n')
 return fs.readFileSync(process.env.HOME+'/'+name)
}
syncBuiltinESMExports()`)
  const run=(...args)=>execFileSync(process.execPath,['--import',pre,cli,'skill-shelf',...args],{env:{HOME:home,MEMPOOL_HOME:home},stdio:'pipe',encoding:'utf8'})
  const pack=(name,rel='SKILL.md')=>{
    const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
    cipher.setAAD(Buffer.from(name))
    const body=Buffer.from('---\nname: '+name+'\ndescription: sample\n---').toString('base64')
    const blob=Buffer.concat([iv,cipher.update(gzipSync(JSON.stringify([[rel,body,false]]))),cipher.final(),cipher.getAuthTag()])
    const sha=createHash('sha256').update(blob).digest('hex')
    fs.writeFileSync(path.join(home,sha+'.bin'),blob)
    return {key:key.toString('hex'),sha}
  }
  const first=pack('demo'),second=pack('next')
  const save=next=>fs.writeFileSync(path.join(home,'team-skills.json'),JSON.stringify([{name:'demo',detail:'x',source:'team',also:['next'],packs:{demo:first,next}}]))
  save({...second,key:first.key})
  assert.ok(!run('list').includes(first.key))
  assert.ok(!fs.existsSync(path.join(home,'calls')))
  assert.throws(()=>run('on','demo'))
  assert.deepEqual(fs.readdirSync(path.join(home,'skill-shelf')),[])
  save(pack('next','../../bad'))
  assert.throws(()=>run('on','demo'))
  assert.ok(!fs.existsSync(path.join(home,'bad')))
  save(second)
  run('on','demo')
  run('off','demo')
  fs.unlinkSync(path.join(home,'calls'))
  run('on','demo')
  assert.ok(!fs.existsSync(path.join(home,'calls')))
  for(const name of ['demo','next'])assert.ok(fs.existsSync(path.join(home,'.codex/skills',name,'SKILL.md')))
})

test('仅使用已启用的 Mac 回环 HTTPS 代理',async()=>{
  const {localProxy}=await import('../dist/skill-remote.js')
  const value='  HTTPSEnable : 1\n  HTTPSProxy : 127.0.0.1\n  HTTPSPort : 7890\n'
  assert.deepEqual(localProxy(value),['--proxy','http://127.0.0.1:7890'])
  for(const invalid of [value.replace('127.0.0.1','example.invalid'),value.replace('7890','99999'),value.replace('Enable : 1','Enable : 0')])
    assert.deepEqual(localProxy(invalid),[])
})
