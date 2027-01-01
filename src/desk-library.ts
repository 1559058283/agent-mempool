import {createHash} from 'node:crypto'
import {catalog,card} from './a2a.js'
import {personalNotes} from './personal.js'

function visible(s:string){
  return s.replace(/<ADDITIONAL_METADATA\b[^>]*>[\s\S]*?(?:<\/ADDITIONAL_METADATA>|$)/gi,'')
    .replace(/<\/?(?:USER_REQUEST|ADDITIONAL_METADATA)>/gi,'')
}
function readable(s:string){
  return visible(s).replace(/^#{1,6}\s+/,'')
    .replace(/\x60([^\x60\n]+)\x60|\*\*(?!\s)([^*\n]+)\*\*/g,'$1$2')
    .replace(/^[-*+]\s+/,'• ').trim()
}

// Split on authored headings only. The same redacted text feeds both desktop readers.
function article(id:string,note:{title:string,lines:string[]}){
  type Block={label:string,text:string,code?:true}
  const blocks:Block[]=[]
  let label='',fence='',lines:string[]=[]
  const flush=()=>{
    const text=lines.join('\n').trim()
    if(text||label) blocks.push(fence?{label,text,code:true}:{label,text})
    label=fence='';lines=[]
  }
  const title=readable(note.title).replace(/^个人 · /,'')
  const raw=visible(note.lines.join('\n')).trim().split('\n')
  for(const [i,line] of raw.entries()){
    if(fence){
      if(line.startsWith(fence)&&!line.slice(fence.length).trim()) flush()
      else lines.push(line)
      continue
    }
    const start=line.match(/^(\x60{3,}|~{3,})(.*)$/)
    if(start){flush();fence=start[1];label=start[2].trim();continue}
    const text=readable(line)
    if(i===0&&raw.length>1&&text===title) continue
    const field=text.match(/^(结论|核心结论|适用条件|适用范围|风险|注意|限制|证据|验证方法|来源)\s*[:：]\s*(.*)$/)
    if(field){flush();label=field[1];if(field[2])lines.push(field[2])}
    else if(/^#{1,6}\s+/.test(line)){flush();label=text}
    else lines.push(text)
  }
  flush()
  const body=blocks.map(b=>[b.label,b.text].filter(Boolean).join('\n')).join('\n\n')
  // Bound native view counts for machine-generated notes without truncating the text.
  return blocks.length<=48 ? {id,body,blocks}:{id,body}
}

// Only narrow the directory scan. Always check the live catalog ID and approved version.
const locator=(path:string)=>createHash('sha256').update(path).digest('hex')
export function deskLibrary(action:string,id?:string){
  if(action==='notes')return [
    ...personalNotes().map(n=>({title:readable(n.title),repo:'个人',id:n.hash})),
    ...catalog().map(({title,repo,id,path})=>({title:readable(title),repo,id:locator(path)+'.'+id}))
  ]
  if(action==='detail' && id){
    if(/^[a-f0-9]{64}$/.test(id)){
      const mine=personalNotes().filter(n=>n.hash===id)
      if(mine.length===1)return article(id,mine[0])
    }else if(/^(?:[a-f0-9]{64}\.)?[a-f0-9]{10}$/.test(id)){
      // Older desktop clients keep the short catalog ID until they refresh.
      const [key,version]=id.split('.')
      const matches=catalog('',version?path=>locator(path)===key:undefined).filter(row=>row.id===(version||key))
      if(matches.length===1){
        const note=card(matches[0].path)
        if(note.hash===matches[0].hash)return article(id,note)
      }
    }
  }
  throw Error('笔记已变化，请刷新知识库')
}
