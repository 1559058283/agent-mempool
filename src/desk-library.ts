import {catalog,card} from './a2a.js'
import {personalNotes} from './personal.js'

function readable(s:string){
  return s.replace(/<\/?(?:USER_REQUEST|ADDITIONAL_METADATA)>/gi,'').replace(/^#{1,6}\s+|[*\x60]{1,3}/gm,'').trim()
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
        return {id,body:readable(note.lines.join('\n')).replace(/\n{3,}/g,'\n\n')}
    }
  }
  throw Error('笔记已变化，请刷新知识库')
}
