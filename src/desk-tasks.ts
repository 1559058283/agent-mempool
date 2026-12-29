import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {local,locked,redactLocal,replace} from './store.js'
import {linkedTasks} from './desk-sources.js'

type State='todo'|'active'|'done'
type Task={id:string,title:string,state:State,updated:number,revision:string,trashed?:boolean}
export type LinkedTask=Omit<Task,'state'|'trashed'> & {
  source:'flow'|'team',state:State|'attention',label:string,detail:string
}
type Shelf={tasks:Task[],hidden:Record<string,string>}

function title(input:string){
  const value=input.trim()
  if(!value||value.length>120||/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value))throw Error('请用一行写下任务，最多 120 个字符')
  return redactLocal(value)
}
function read(file:string):Shelf {
  if(!fs.existsSync(file))return {tasks:[],hidden:{}}
  const shelf=JSON.parse(fs.readFileSync(file,'utf8')) as Shelf
  if(!Array.isArray(shelf?.tasks)||!shelf.hidden||Array.isArray(shelf.hidden)||typeof shelf.hidden!=='object'||
    shelf.tasks.some(t=>!t||typeof t.id!=='string'||typeof t.revision!=='string'||typeof t.title!=='string'||
      !Number.isFinite(t.updated)||!['todo','active','done'].includes(t.state)))throw Error('任务文件异常，未覆盖')
  return shelf
}

// Workflow state belongs to its executor. Only a matching, completed revision may be hidden.
export async function deskTasks([action='list',id,revision]:string[],input=''){
  const file=local('desk-tasks.json')
  const run=async()=>{
    const data=read(file)
    let linked:LinkedTask[]=[],skipped=0
    try{({items:linked,skipped}=await linkedTasks())}catch{skipped++}
    if(action==='add'){
      data.tasks.unshift({id:randomUUID(),title:title(input),updated:Date.now(),state:'todo',revision:randomUUID()})
    }else if(action!=='list'){
      const task=data.tasks.find(t=>t.id===id)
      if(task){
        if(task.revision!==revision||!!task.trashed!==(action==='restore'))throw Error('任务已变化，请刷新')
        switch(action){
          case 'rename':task.title=title(input);break
          case 'active':case 'todo':case 'done':task.state=action;break
          case 'trash':task.trashed=true;break
          case 'restore':delete task.trashed;break
          default:throw Error('未知任务操作')
        }
        task.updated=Date.now()
        task.revision=randomUUID()
      }else{
        const source=linked.find(t=>t.id===id)
        if(!source||source.state!=='done'||source.revision!==revision)throw Error('仅能移除已结束的流程，请刷新')
        if(action==='trash')data.hidden[id]=revision
        else if(action==='restore')delete data.hidden[id]
        else throw Error('请在原流程操作')
      }
    }
    if(action!=='list')replace(file,JSON.stringify(data))
    const items=[...data.tasks.map(t=>({...t,source:'local'})),
      ...linked.map(t=>({...t,trashed:t.state==='done'&&data.hidden[t.id]===t.revision}))]
    const order={attention:0,active:1,todo:2,done:3}
    items.sort((a,b)=>order[a.state]-order[b.state]||b.updated-a.updated)
    return {items,skipped}
  }
  return action==='list'?run():locked(file,run)
}
