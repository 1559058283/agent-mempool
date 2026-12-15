import fs from 'node:fs'
import path from 'node:path'
import {local,locked,replace} from './store.js'

const list=()=>local('ignored-sessions.json')
export function ignoredSessions():Set<string> {
  const file=list()
  if(!fs.existsSync(file)) return new Set()
  if(!fs.lstatSync(file).isFile()) throw Error('忽略清单须为普通文件')
  const values:unknown=JSON.parse(fs.readFileSync(file,'utf8'))
  if(!Array.isArray(values)||values.some(value=>typeof value!=='string')) throw Error('忽略清单格式无效')
  return new Set(values)
}

export function sessionKey(file:string) {
  const at=file.search(/#(?:ses_|cursor-(?:composer-|tab-))/)
  const plain=at===-1?file:file.slice(0,at)
  return fs.realpathSync(plain)+(at===-1?'':file.slice(at))
}

export async function setIgnored(file:string,ignore:boolean) {
  const key=sessionKey(path.resolve(file))
  return locked(list(),()=>{
    const entries=ignoredSessions()
    if(ignore) entries.add(key)
    else entries.delete(key)
    replace(list(),JSON.stringify([...entries].sort(),null,2)+'\n')
    return JSON.stringify({ignored:ignore})
  })
}
