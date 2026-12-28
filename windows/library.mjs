import {createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {bookmarks,saveBookmark,suggestBookmarks} from '../dist/bookmarks.js'
import {personal,personalNotes} from '../dist/personal.js'
import {catalog,card} from '../dist/a2a.js'

const groups=[
  ['日志与监控',/\b(grafana|elk|sentry|kibana)\b|日志|监控|告警|大盘/i],
  ['代码与发布',/\b(git|github|gitlab|jenkins|paas)\b|流水线|部署|发布|代码/i],
  ['需求与文档',/\b(jira|cf|wiki|confluence|docs|notion)\b|需求|文档|工单|说明|知识库|周报/i],
  ['数据查询',/\b(archery|sql|mongo)\b|数据库|查库|数据查询|报表|数仓/i],
  ['业务后台',/\b(admin|console)\b|管理|运营|后台|配置|控制台|官网/i],
  ['AI 工具',/\b(ai|claude|openai|gemini|chatgpt)\b|模型|智能体|助手/i]
]
export function linkRows(rows){
  return rows.flatMap(({title,url})=>{
    if(!URL.canParse(url))return []
    const u=new URL(url)
    if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return []
    const group=groups.find(([,re])=>re.test(title+' '+u.hostname))?.[0]??'其他'
    return [{title,group,url:u.href,site:u.hostname,key:createHash('sha256').update(u.href).digest('hex')}]
  })
}
function saveNote(text){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[fileURLToPath(new URL('../dist/cli.js',import.meta.url)),'personal','save'],{windowsHide:true,stdio:['pipe','ignore','ignore']})
    child.on('error',reject)
    child.stdin.on('error',reject)
    child.on('close',code=>code===0?resolve(true):reject(Error()))
    child.stdin.end(text)
  })
}
const clean=s=>s.replace(/<\/?(?:USER_REQUEST|ADDITIONAL_METADATA)>/gi,'').replace(/^#{1,6}\s+|[*\x60]{1,3}/gm,'').trim()
export async function library(op,id,text){
  switch(op){
    case 'links':return linkRows(bookmarks())
    case 'suggest':return linkRows(await suggestBookmarks())
    case 'add':await saveBookmark(id,text);return true
    case 'save':return saveNote(text)
    case 'scan':return (await personal('scan')).map(({id,client,title,day})=>({id,client,title:clean(title),day}))
    case 'archive':
      if(!/^[a-f0-9]{24}$/.test(id))throw Error()
      await personal('prepare-id',id)
      return true
    case 'notes':return [
      ...personalNotes().map(n=>({title:clean(n.title),repo:'个人',id:n.hash})),
      ...catalog().map(({title,repo,id})=>({title:clean(title),repo,id}))
    ]
    case 'detail':{
      const personalNote=personalNotes().find(n=>n.hash===id)
      const note=personalNote??card(catalog().find(row=>row.id===id).path)
      return {id,body:clean(note.lines.join('\n')).replace(/\n{3,}/g,'\n\n')}
    }
  }
}
