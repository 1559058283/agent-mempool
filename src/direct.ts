import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {create,local,locked,redact} from './store.js'

function destination(client:string,id:string) {
  if(!['codex','claude','antigravity','opencode'].includes(client)||!id.trim()||id.length>512) throw Error('会话不可用')
  return local('direct',createHash('sha256').update(JSON.stringify([client,id])).digest('hex')+'.txt')
}

// Independent of cwd. Never fall back to another thread, even in the same project.
export async function sendDirect(client:string,id:string,text:string) {
  const file=destination(client,id)
  await locked(file,()=>create(file,redact(text)))
}

export async function readDirect(client?:string,id?:string) {
  if(!id||!client||process.env.MEMPOOL_COLLAB==='0'||!['codex','claude','antigravity','opencode'].includes(client)) return ''
  const file=destination(client,id)
  if(!fs.existsSync(file)) return ''
  return locked(file,()=>{
    if(!fs.lstatSync(file,{throwIfNoEntry:false})?.isFile()) return ''
    const content=redact(fs.readFileSync(file,'utf8'))
    fs.unlinkSync(file)
    return content
  })
}
