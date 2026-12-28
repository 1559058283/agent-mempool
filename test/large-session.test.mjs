import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {sessionContent} from '../dist/session-sources.js'
test('Codex migration preserves UTF-8, long messages and the last line around snapshots',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mp-long-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const file=path.join(dir,'dialog.jsonl')
 const line=(type,payload)=>JSON.stringify({timestamp:'2026-12-01T00:00:00Z',ordinal:2,type,payload})
 const message=(role,text)=>line('response_item',{type:'message',role,content:[{type:'input_text',text}]})
 const text='文档🍵'.repeat(40000)
 fs.writeFileSync(file,[line('session_meta',{id:'example'}),message('user',text),line('compacted',{replacement_history:['a'.repeat(12000000)]}),'{partial',message('assistant','保留回复')].join('\n'))
 const data=sessionContent({client:'codex',file})
 assert.equal(data.id,'example')
 assert.deepEqual(data.turns.map(t=>t.text),[text,'保留回复'])
})
