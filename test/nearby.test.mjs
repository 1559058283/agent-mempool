import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

for(const mode of ['default','decline','all','guest-override'])test('Nearby • 双端确认与授权范围 '+mode,{timeout:45000},async t=>{
  const all=mode==='all',accept=all||mode==='default'
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'near-'))
  const children=[]
  t.after(()=>{children.forEach(p=>p.kill());fs.rmSync(root,{recursive:true,force:true})})
  function start(name,guest,script){
    const mod=new URL('../dist/nearby.js',import.meta.url).href
    const p=spawn(process.execPath,['--input-type=module','-e',script??`import {nearby} from '${mod}';try{console.log(await nearby('${name}',${guest},true))}catch{console.log('STOP')}`],{env:{HOME:root,MEMPOOL_HOME:path.join(root,name)}})
    children.push(p)
    const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
    return {read:async()=>(await lines.next()).value,send:s=>p.stdin.write(s+'\n')}
  }
  const a=start('MP-112233',false),endpoint=await a.read()
  assert.match(endpoint,/^NEAR 127\.0\.0\.1 \d+$/)
  const b=start('MP-445566',true)
  b.send(endpoint.slice(5)+' MP-112233')
  const req=await a.read()
  assert.match(req,/^REQUEST MP-445566 [0-9a-f]{10}$/)
  const pin=req.split(' ')[2]
  assert.equal(await b.read(),'REQUEST MP-112233 '+pin)
  a.send((all||mode==='decline'?'SHARE-ALL ':'SEND ')+pin)
  await new Promise(r=>setTimeout(r,60))
  assert.deepEqual(fs.readdirSync(root),[])
  b.send((mode==='guest-override'?'SHARE-ALL ':'SEND ')+(mode==='decline'?'wrong':pin))
  for(const proc of [a,b])assert.equal(await proc.read(),!accept?'STOP':all&&proc===a?'NEARBOUND-ALL':'NEARBOUND')
  if(!accept)return assert.deepEqual(fs.readdirSync(root),[])
  const ids={}
  for(const name of ['MP-112233','MP-445566']){
    const dir=path.join(root,name,'colleagues')
    const record=JSON.parse(fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0])))
    ids[record.side]=record.id
    assert.deepEqual(record.cards,[]);assert.equal(record.allNotes,all&&record.side==='host');assert.equal(record.until,0)
  }
  const mod=new URL('../dist/colleagues.js',import.meta.url).href
  const host=script=>start('MP-112233',false,`import {servePeer,colleague} from '${mod}';${script}`)
  const server=host(`await servePeer('${ids.host}',true)`)
  assert.equal(await server.read(),'READY')
  const dir=path.join(root,'MP-112233','projects','sandbox','id','changes')
  fs.mkdirSync(dir,{recursive:true})
  fs.writeFileSync(path.join(dir,'orchid.md'),'---\ntitle: Orchid\nstatus: active\n---\nOrchid uses EmeraldRouter')
  const query=()=>start('MP-445566',true,`import {ask} from '${mod}';console.log((await ask('${ids.guest}','Orchid',true)).includes('EmeraldRouter'))`).read()
  assert.equal(await query(),String(all))
  for(const op of ['scope-all','scope-selected']){
    assert.equal(await host(`console.log(await colleague('${op}','${ids.host}'))`).read(),'OK')
    assert.equal(await query(),op==='scope-all'?'true':'false')
  }
})
