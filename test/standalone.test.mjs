import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'

test('独立安装不新增 Skill，旧版链接脱离应用后可用，保留其他用户安装',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'standalone-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}))
  const run=()=>execFileSync(process.execPath,['scripts/detach-legacy-skill.mjs'],{env:{HOME:home}})
  run()
  assert.deepEqual(fs.readdirSync(home),[])
  const old=path.join(home,'Applications/Mempool Community.app/Contents/Resources/skills/mempool-peer')
  const link=path.join(home,'.codex/skills/mempool-peer'),other=path.join(home,'.claude/skills/mempool-peer')
  for(const dir of [old,path.dirname(link),other])fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(path.join(old,'SKILL.md'),'example')
  fs.writeFileSync(path.join(other,'SKILL.md'),'user')
  fs.symlinkSync(old,link)
  run();run()
  fs.renameSync(old,old+'.backup')
  assert.equal(fs.readFileSync(path.join(link,'SKILL.md'),'utf8'),'example')
  assert.equal(fs.readFileSync(path.join(other,'SKILL.md'),'utf8'),'user')
})
