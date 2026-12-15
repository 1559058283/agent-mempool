import fs from 'node:fs'
import path from 'node:path'
import {createInterface} from 'node:readline'
import {local,locked,redactLocal,replace} from './store.js'
import {scheduleXerj} from './xerj-sync.js'

type Bookmark={title:string,url:string}
const file=()=>local('projects','_global','bookmarks.md')
function readBookmarks(){
  const f=file()
  return fs.lstatSync(f,{throwIfNoEntry:false})?.isFile()?fs.readFileSync(f,'utf8'):''
}
export function bookmarks():Bookmark[]{
  const rows=new Map<string,Bookmark>()
  for(const [,title,url] of redactLocal(readBookmarks()).matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g)){
    if(!url.includes('[REDACTED]')&&!rows.has(url)) rows.set(url,{title,url})
  }
  return [...rows.values()]
}

// Shared suggestions may keep ordinary page IDs, never signed or login URLs.
function candidate(title:string,raw:string):Bookmark|undefined {
  if(raw.length>2048 || /[\s<>()\[\]\\]/.test(raw)) return
  try {
    const u=new URL(raw), decoded=decodeURIComponent(raw)
    if(!['https:','http:'].includes(u.protocol)||u.username||u.password||
      /(?:redacted|oauth|password|secret|token|api[_-]?key|signature|ticket=|code=|invite\/|reset\/)/i.test(decoded)||
      redactLocal(decoded)!==decoded || [...u.searchParams.keys()].some(k=>!['id','pageId','projectId','applicationId','tenantId','filter'].includes(k))||
      (u.hash && /[?=&]/.test(u.hash))) return
    const label=title && !/^https?:\/\//i.test(title)?title:decodeURIComponent(u.pathname.split('/').filter(Boolean).pop()??u.hostname)
    return {url:u.href,title:redactLocal(label).replace(/[\[\]\r\n]/g,' ').trim().slice(0,90)||u.hostname}
  } catch {return}
}

export async function suggestBookmarks(){
  const rows=new Map<string,Bookmark>(), known=new Set(bookmarks().filter(b=>URL.canParse(b.url)).map(b=>new URL(b.url).href))
  async function scan(dir:string){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      if(entry.name.startsWith('.')) continue
      const f=path.join(dir,entry.name)
      if(entry.isDirectory()) {await scan(f);continue}
      if(!entry.isFile()||!entry.name.endsWith('.md')) continue
      let user=false
      for await(const line of createInterface({input:fs.createReadStream(f),crlfDelay:Infinity})){
        if(/^(用户|助手|工具)[：:]/.test(line)) user=/^用户[：:]/.test(line)
        if(!user||!line.includes('http')) continue
        for(const m of line.matchAll(/(?:\[([^\]\n]{1,180})\]\()?\b(https?:\/\/[^\s<>`"'()\[\]，。；！？、]+)/gi)){
          const item=candidate(m[1]??'',m[2].replace(/[.,;]+$/,''))
          if(item&&!known.has(item.url)&&!rows.has(item.url)) rows.set(item.url,item)
        }
      }
    }
  }
  const dir=local('archive')
  if(fs.existsSync(dir)) await scan(dir)
  return [...rows.values()]
}

export async function saveBookmark(title:string,url:string){
  const item=candidate(title,url)
  if(!item) throw Error('链接无法收录')
  await locked(file(),()=>{
    const raw=readBookmarks()
    if(bookmarks().some(b=>b.url===item.url||URL.canParse(b.url)&&new URL(b.url).href===item.url)) return
    replace(file(),raw.trimEnd()+'\n- ['+item.title+']('+item.url+')\n')
  })
  scheduleXerj('projects')
}
