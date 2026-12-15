import {createRequire} from 'node:module'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {terms} from '../evidence.js'
import type {Provider} from './registry.js'

// Optional adapters are loaded only on explicit selection.
export const mini:Provider=({docs,query})=>{
  const MiniSearch=createRequire(join(homedir(),'.local/share/agent-mempool/search-js-v1/package.json'))('minisearch')
  const db=new MiniSearch({fields:['title','body'],tokenize:terms})
  db.addAll(docs.map((d,id)=>({id,title:d.title,body:d.lines.join('\n')})))
  return db.search(query,{boost:{title:2}}).map(({id,score}:{id:number,score:number})=>({index:id,score}))
}
export const fts:Provider=async({docs,query,top})=>{
  const tokens=[...new Set(terms(query))].slice(0,64)
  if(!tokens.length) return []
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(':memory:')
  try {
    db.exec('CREATE VIRTUAL TABLE notes USING fts5(title,body); BEGIN')
    const insert=db.prepare('INSERT INTO notes(rowid,title,body) VALUES(?,?,?)')
    docs.forEach((d,i)=>insert.run(i+1,terms(d.title).join(' '),d.words.join(' ')))
    db.exec('COMMIT')
    const match=tokens.map(t=>'"'+t.replaceAll('"','""')+'"').join(' OR ')
    return db.prepare('SELECT rowid,-bm25(notes,2,1) AS score FROM notes WHERE notes MATCH ? ORDER BY score DESC,rowid LIMIT ?')
      .all(match,Math.max(32,top*4)).map(r=>({index:Number(r.rowid)-1,score:Number(r.score)}))
  } finally {db.close()}
}
