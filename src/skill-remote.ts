import fs from 'node:fs'
import path from 'node:path'
import {createDecipheriv,createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {execFileSync} from 'node:child_process'

export type Pack={sha:string,key:string}
export function unpack(pack:Pack,name:string,root:string){
  if(![pack.sha,pack.key].every(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)))throw Error()
  const blob=download('skills/'+pack.sha+'.bin',pack.sha)
  const dec=createDecipheriv('aes-256-gcm',Buffer.from(pack.key,'hex'),blob.subarray(0,12))
  dec.setAAD(Buffer.from(name))
  dec.setAuthTag(blob.subarray(-16))
  const plain=Buffer.concat([dec.update(blob.subarray(12,-16)),dec.final()])
  const files=JSON.parse(gunzipSync(plain,{maxOutputLength:32*1024*1024}).toString())
  if(!Array.isArray(files)||files.length>2000)throw Error()
  for(const [rel,body,exec] of files){
    if(typeof rel!=='string'||rel.split('/').some(n=>!n||n.startsWith('.')||/[\\\x00]/.test(n)))throw Error()
    const out=path.join(root,name,rel)
    fs.mkdirSync(path.dirname(out),{recursive:true,mode:0o700})
    fs.writeFileSync(out,Buffer.from(body,'base64'),{flag:'wx',mode:exec?0o700:0o600})
  }
}

export function download(file:string,sha:string,ref='main'){
  const repo='1559058283/agent-mempool'
  const endpoint='repos/'+repo+'/contents/'+file+'?ref='+ref
  const accept='Accept: application/vnd.github.raw+json'
  const calls:[string,string[]][]=[
    ['/usr/bin/curl',['-qfsS','--http1.1','--proto','=https','--connect-timeout','4','--max-time','15','-H',accept,
      'https://raw.githubusercontent.com/'+repo+'/'+ref+'/'+file]],
    ['/usr/bin/curl',['-qfsS','--proto','=https','--connect-timeout','4','--max-time','15','-H',accept,
      'https://api.github.com/'+endpoint]]
  ]
  for(const bin of ['/opt/homebrew/bin/gh','/usr/local/bin/gh']){
    if(fs.existsSync(bin))calls.push([bin,['api','--hostname','github.com','-H',accept,endpoint]])
  }
  for(const [bin,args] of calls){
    try{
      const data=execFileSync(bin,args,{timeout:18000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','ignore']})
      if(createHash('sha256').update(data).digest('hex')===sha)return data
    }catch{}
  }
  throw Error('无法下载或校验 Skill')
}
