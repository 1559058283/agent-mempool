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

// Only return a current catalog entry. The UI never supplies a file path.
export function deskLibrary(action:string,id?:string){
  const personal=personalNotes(), projects=catalog()
  if(action==='notes')return [
    ...personal.map(n=>({title:readable(n.title),repo:'个人',id:n.hash})),
    ...projects.map(({title,repo,id})=>({title:readable(title),repo,id}))
  ]
  if(action==='detail' && id){
    const mine=personal.filter(n=>n.hash===id)
    const matches=projects.filter(row=>row.id===id)
    if(mine.length+matches.length===1){
      const note=mine[0]??card(matches[0].path)
      if(note.hash===(mine[0]?.hash??matches[0].hash))
        return article(id,note)
    }
  }
  throw Error('笔记已变化，请刷新知识库')
}
