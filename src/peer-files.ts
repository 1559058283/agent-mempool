// Only the desktop CLI can initiate a transfer. No MCP file operations.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import type {TLSSocket} from 'node:tls'
import {redact} from './store.js'

const limit=16*1024*1024
const reject=()=>Error('仅支持 16 MiB 内普通文件或单个 Skill 目录，请排除凭据和符号链接')
const privateName=/(^config\.ya?ml$|^history\.jsonl$|^secrets?$|^\.|密码仓|^auth\.json$|credential|secret|token|\.env($|\.)|\.(pem|p12|key|pfx)$|^id_(rsa|ed25519))/i
export type Offer={op:'file',name:string,bytes:number,transfer?:string,sha256?:string}
const digest=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex')
function validateName(name:string){
  if(typeof name!=='string'||!name||name.length>150||privateName.test(name)||redact(name)!==name||
    /[\\/:*?"<>|\p{Cc}\p{Cf}]|[. ]$/u.test(name)||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name))throw reject()
}
export function validate({name,bytes,transfer,sha256}:Offer){
  validateName(name)
  if(!Number.isSafeInteger(bytes)||bytes<1||bytes>limit)throw reject()
  if(transfer!==undefined||sha256!==undefined){
    if(typeof transfer!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(transfer)||
      typeof sha256!=='string'||!/^[a-f0-9]{64}$/.test(sha256))throw reject()
  }
}
export function prepareFile(file:string){
  if(!path.isAbsolute(file)||file.split(path.sep).includes('密码仓')||fs.realpathSync(file).split(path.sep).includes('密码仓'))throw reject()
  if(fs.realpathSync(file).split(path.sep).some(p=>/^(\.ssh|\.aws|\.gnupg|\.agent-mempool(?:-community)?|Keychains|claude-vanish)$/i.test(p)))throw reject()
  const stat=fs.lstatSync(file)
  let name=path.basename(file),data:Buffer,entries:number|undefined,version:string|undefined
  if(stat.isFile()&&stat.nlink===1){
    validate({op:'file',name,bytes:stat.size})
    data=fs.readFileSync(file)
  }else if(stat.isDirectory()&&/^[a-z\d][\w-]{0,80}$/i.test(name)){
    const manifest=path.join(file,'SKILL.md')
    if(!fs.lstatSync(manifest,{throwIfNoEntry:false})?.isFile())throw reject()
    const files:string[]=[]
    let total=0
    function visit(dir:string,depth:number){
      if(depth>10)throw reject()
      for(const part of fs.readdirSync(dir)){
        if(['.git','.DS_Store','node_modules','__pycache__'].includes(part))continue
        validateName(part)
        if(part.startsWith('-'))throw reject()
        const item=path.join(dir,part),st=fs.lstatSync(item)
        if(st.isDirectory()){visit(item,depth+1);continue}
        if(!st.isFile()||st.nlink!==1||(total+=st.size)>limit||files.length>=256)throw reject()
        files.push(path.relative(file,item))
      }
    }
    visit(file,0)
    if(!files.includes('SKILL.md'))throw reject()
    entries=files.length
    const front=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(fs.readFileSync(manifest).subarray(0,4096).toString())
    version=front?.[1].match(/^version:[ \t]*["']?(v?\d+(?:\.\d+){0,3})["']?[ \t]*\r?$/m)?.[1]
    name+='.zip'
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mp-share-'))
    try{
      const out=path.join(tmp,name)
      const bin=process.platform==='win32'?path.join(process.env.SystemRoot!,'System32','tar.exe'):'/usr/bin/tar'
      execFileSync(bin,['-a','-cf',out,'--',...files],{cwd:file,timeout:15000,stdio:'ignore',windowsHide:true,env:{COPYFILE_DISABLE:'1',SystemRoot:process.env.SystemRoot}})
      data=fs.readFileSync(out)
      if(data.toString('ascii',0,2)!=='PK')throw reject()
    }finally{fs.rmSync(tmp,{force:true,recursive:true})}
  }else throw reject()
  const header:Offer={op:'file',name,bytes:data.length,transfer:randomUUID(),sha256:digest(data)}
  validate(header)
  return {header,data,entries,version}
}
export function inspectFile(file:string){
  const {header,entries,version}=prepareFile(file)
  return {...header,entries,version}
}
export async function receiveFile(socket:TLSSocket,offer:Offer,check:()=>void,binding='',label='同事'){
  validate(offer)
  check()
  socket.setTimeout(20000)
  socket.write('"ACCEPT"\n')
  const size=Math.ceil(offer.bytes/3)*4
  let body=''
  for await(const chunk of socket.iterator({destroyOnReturn:false})){
    body+=chunk
    if(body.length>size+1)throw reject()
    if(body.endsWith('\n'))break
  }
  if(socket.destroyed||body.length!==size+1)throw reject()
  const data=Buffer.from(body,'base64')
  if(data.length!==offer.bytes||data.toString('base64')+'\n'!==body)throw reject()
  if(offer.sha256 && digest(data)!==offer.sha256)throw reject()
  check()
  const downloads=path.join(os.homedir(),'Downloads')
  if(fs.lstatSync(downloads,{throwIfNoEntry:false})?.isSymbolicLink())throw reject()
  const dir=path.join(downloads,'Mempool')
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  if(fs.lstatSync(dir).isSymbolicLink())throw reject()
  // A retry after a lost receipt must not overwrite a locally edited file.
  const stable=offer.transfer && path.join(dir,'Received-'+digest(binding+':'+offer.transfer).slice(0,32))
  if(stable && fs.existsSync(stable)){
    if(!fs.lstatSync(stable).isDirectory())throw reject()
    const target=path.join(stable,offer.name),st=fs.lstatSync(target)
    if(!st.isFile()||st.nlink!==1||st.size!==offer.bytes||digest(fs.readFileSync(target))!==offer.sha256)throw reject()
    check()
    socket.end('"SAVED"\n')
    return
  }
  // Unattended transfers must leave room for the rest of the system.
  const disk=fs.statfsSync(dir)
  if(disk.bavail*disk.bsize-data.length<512*1024*1024)throw Object.assign(reject(),{code:'ENOSPC'})
  // Use the local binding, never a sender-supplied path. Preserve extensions on collisions.
  const alias=label.replace(/[^\p{L}\p{N}_ -]/gu,'').trim().slice(0,32)||'同事'
  const folder=path.join(dir,'Received-'+alias+'-'+digest(binding).slice(0,12))
  fs.mkdirSync(folder,{recursive:true,mode:0o700})
  if(!fs.lstatSync(folder).isDirectory())throw reject()
  const ext=path.extname(offer.name)
  const filename=(n:number)=>path.join(folder,n===1?offer.name:path.basename(offer.name,ext)+' ('+n+')'+ext)
  const records=path.join(os.homedir(),'.agent-mempool','file-receipts')
  if(offer.transfer){
    fs.mkdirSync(records,{recursive:true,mode:0o700})
    if(!fs.lstatSync(records).isDirectory())throw reject()
  }
  const receipt=offer.transfer && path.join(records,digest(binding+':'+offer.transfer))
  const previous=receipt && fs.lstatSync(receipt,{throwIfNoEntry:false})
  if(receipt && previous){
    if(!previous.isFile()||previous.nlink!==1||previous.size>5)throw reject()
    const n=Number(fs.readFileSync(receipt,'utf8'))
    if(!Number.isInteger(n)||n<1||n>10000)throw reject()
    const file=filename(n),st=fs.lstatSync(file)
    if(!st.isFile()||st.nlink!==1||st.size!==offer.bytes||digest(fs.readFileSync(file))!==offer.sha256)throw reject()
    check()
    socket.end('"SAVED"\n')
    return
  }
  let n=1,target=filename(n),created=false
  try{
    let fd:number
    for(;;){
      try{fd=fs.openSync(target,'wx',0o600);break}
      catch(e){
        if((e as NodeJS.ErrnoException).code!=='EEXIST'||++n>10000)throw e
        target=filename(n)
      }
    }
    created=true
    try{fs.writeFileSync(fd,data)}finally{fs.closeSync(fd)}
    if(process.platform==='darwin')execFileSync('/usr/bin/xattr',['-w','com.apple.quarantine','0083;'+Math.floor(Date.now()/1000).toString(16)+';Mempool;'+randomUUID(),target])
    if(process.platform==='win32')fs.writeFileSync(target+':Zone.Identifier','[ZoneTransfer]\r\nZoneId=3\r\n')
    check()
    if(receipt)fs.writeFileSync(receipt,String(n),{mode:0o600,flag:'wx'})
  }catch(error){
    if(created)fs.rmSync(target,{force:true})
    try{fs.rmdirSync(folder)}catch{}
    throw error
  }
  console.log('RECEIVED '+JSON.stringify(target))
  socket.end('"SAVED"\n')
}
