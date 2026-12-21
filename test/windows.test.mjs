import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {windowsAgyPaths} from '../dist/antigravity-quota.js'
test('Windows CLI discovery rejects relative PATH entries and shell shims',()=>{
 const files=windowsAgyPaths('C:\\Users\\demo',{PATH:'.;C:\\Tools;relative;D:\\bin'})
 assert(files.includes('C:\\Tools\\agy.exe'))
 assert(files.every(f=>path.win32.isAbsolute(f)&&f.endsWith('agy.exe')))
})
test('bridge returns no private data for empty store or malformed invitation',t=>{
 const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'win-demo-')))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const env={...process.env,HOME:tmp,USERPROFILE:tmp,MEMPOOL_HOME:tmp,MEMPOOL_DISCOVERY_HOME:tmp}
 const input='{"op":"list"}\n{"op":"connect","text":"private-demo"}\n{"op":"meter"}\n'
 const result=execFileSync(process.execPath,['windows/bridge.mjs'],{input,env,encoding:'utf8',timeout:15000})
 assert(!result.includes('private-demo'))
 const rows=result.trim().split('\n').map(s=>JSON.parse(s))
 assert.deepEqual(rows.find(r=>r.kind==='list').data,[])
 assert.equal(rows.find(r=>r.kind==='error').data,'connect')
 assert.equal(rows.find(r=>r.kind==='meter').data.tokens,0)
})
