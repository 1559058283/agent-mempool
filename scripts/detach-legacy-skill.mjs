// v0.4.2 installed optional links inside the app bundle. Preserve only those links.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {randomUUID} from 'node:crypto'

const home=os.homedir()
const old=path.join(home,'Applications/Mempool Community.app/Contents/Resources/skills/mempool-peer')
const roots=[process.env.CODEX_HOME||path.join(home,'.codex'),process.env.CLAUDE_CONFIG_DIR||path.join(home,'.claude')]
for(const root of new Set(roots)){
  const link=path.join(root,'skills/mempool-peer')
  if(!fs.lstatSync(link,{throwIfNoEntry:false})?.isSymbolicLink()||fs.readlinkSync(link)!==old)continue
  const src=path.join(old,'SKILL.md')
  if(!fs.lstatSync(src,{throwIfNoEntry:false})?.isFile())continue
  const dest=path.join(home,'.agents/skills/mempool-peer')
  const target=path.join(dest,'SKILL.md')
  if(!fs.existsSync(dest)){
    fs.mkdirSync(dest,{recursive:true,mode:0o700})
    fs.copyFileSync(src,target,fs.constants.COPYFILE_EXCL)
  }
  if(!fs.lstatSync(dest).isDirectory()||!fs.lstatSync(target,{throwIfNoEntry:false})?.isFile()||
    !fs.readFileSync(src).equals(fs.readFileSync(target)))throw Error('已有不同版本的 mempool-peer，请先手动核对。')
  const temp=link+'.'+randomUUID()
  fs.symlinkSync(dest,temp)
  try {fs.renameSync(temp,link)} finally {fs.rmSync(temp,{force:true})}
}
