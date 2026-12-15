import fs from 'node:fs'
import {parseDocument} from 'yaml'
import {localSettings,local,locked,replace} from './store.js'

const names=['auto_inject','auto_pack_on_exit','mcp_lazy_pack'] as const
type ControlKey=typeof names[number]
export function control(settings=localSettings()) {
  return Object.fromEntries(names.map(name=>[name,settings.control?.[name]===true])) as Record<ControlKey,boolean>
}
export async function setControl(values:string[]) {
  if(!values.length) throw Error('请提供 --set 开关=true|false')
  const entries=values.map(value=>{
    const [name,enabled]=value.split('=')
    if(!names.includes(name as ControlKey) || !/^(true|false)$/.test(enabled || '') || value!==name+'='+enabled) throw Error('无效的 --set 开关')
    return {name,enabled:enabled==='true'}
  })
  const file=local('config.yaml')
  return locked(file,()=>{
    const doc=parseDocument(fs.existsSync(file)?fs.readFileSync(file,'utf8'):'{}')
    if(doc.errors.length) throw Error('config.yaml 格式无效')
    for(const {name,enabled} of entries) doc.setIn(['control',name],enabled)
    replace(file,String(doc))
    return JSON.stringify({control:control(doc.toJS())})
  })
}
