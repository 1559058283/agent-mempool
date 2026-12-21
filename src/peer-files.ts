// Only the desktop CLI can initiate a transfer. No MCP file operations.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import type {TLSSocket} from 'node:tls'
import {redact} from './store.js'

const limit=16*1024*1024
const reject=()=>Error('仅支持 16 MiB 内普通文件或单个 Skill 目录，请排除凭据和符号链接')
const privateName=/(^config\.ya?ml$|^history\.jsonl$|^secrets?$|^\.|密码仓|^auth\.json$|credential|secret|token|\.env($|\.)|\.(pem|p12|key|pfx)$|^id_(rsa|ed25519))/i
export type Offer={op:'file',name:string,bytes:number}
export function validate({name,bytes}:Offer){
  if(typeof name!=='string'||!name||name.length>150||privateName.test(name)||redact(name)!==name||
    /[\\/:*?"<>|\p{Cc}\p{Cf}]|[. ]$/u.test(name)||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)||
    !Number.isSafeInteger(bytes)||bytes<1||bytes>limit)throw reject()
}
export function prepareFile(file:string){
  if(!path.isAbsolute(file)||file.split(path.sep).includes('密码仓')||fs.realpathSync(file).split(path.sep).includes('密码仓'))throw reject()
  if(fs.realpathSync(file).split(path.sep).some(p=>/^(\.ssh|\.aws|\.gnupg|\.agent-mempool(?:-community)?|Keychains|claude-vanish)$/i.test(p)))throw reject()
  const stat=fs.lstatSync(file)
  let name=path.basename(file),data:Buffer
  if(stat.isFile()&&stat.nlink===1){
    validate({op:'file',name,bytes:stat.size})
    data=fs.readFileSync(file)
  }else if(stat.isDirectory()&&/^[a-z\d][\w-]{0,80}$/i.test(name)){
    const files:string[]=[]
    let total=0
    function visit(dir:string,depth:number){
      if(depth>10)throw reject()
      for(const part of fs.readdirSync(dir)){
        if(['.git','.DS_Store','node_modules','__pycache__'].includes(part))continue
        if(privateName.test(part)||/[\r\n\\]/.test(part)||part.startsWith('-'))throw reject()
        const item=path.join(dir,part),st=fs.lstatSync(item)
        if(st.isDirectory()){visit(item,depth+1);continue}
        if(!st.isFile()||st.nlink!==1||(total+=st.size)>limit||files.length>=256)throw reject()
        files.push(path.relative(file,item))
      }
    }
    visit(file,0)
    if(!files.includes('SKILL.md'))throw reject()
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
  const header:Offer={op:'file',name,bytes:data.length}
  validate(header)
  return {header,data}
}
function confirm(socket:TLSSocket,offer:Offer){
  const nonce=randomUUID()
  return new Promise<boolean>(resolve=>{
    function finish(ok:boolean){
      clearTimeout(timer);process.stdin.off('data',answer);socket.off('close',stop);resolve(ok)
    }
    const stop=()=>finish(false)
    const timer=setTimeout(stop,90000)
    function answer(data:Buffer){
      const text=String(data).trim()
      if(text===nonce+' yes'||text===nonce+' no')finish(text.endsWith(' yes'))
    }
    socket.once('close',stop)
    process.stdin.on('data',answer)
    console.log('FILE '+JSON.stringify({nonce,name:offer.name,bytes:offer.bytes}))
  })
}
export async function receiveFile(socket:TLSSocket,offer:Offer,check:()=>void){
  validate(offer)
  socket.setTimeout(95000)
  if(!await confirm(socket,offer))return socket.end('"DECLINED"\n')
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
  check()
  const downloads=path.join(os.homedir(),'Downloads')
  if(fs.lstatSync(downloads,{throwIfNoEntry:false})?.isSymbolicLink())throw reject()
  const dir=path.join(downloads,'Mempool')
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  if(fs.lstatSync(dir).isSymbolicLink())throw reject()
  const folder=fs.mkdtempSync(path.join(dir,'Received-'))
  const target=path.join(folder,offer.name)
  fs.writeFileSync(target,data,{flag:'wx',mode:0o600})
  try{
    if(process.platform==='darwin')execFileSync('/usr/bin/xattr',['-w','com.apple.quarantine','0083;'+Math.floor(Date.now()/1000).toString(16)+';Mempool;'+randomUUID(),target])
    if(process.platform==='win32')fs.writeFileSync(target+':Zone.Identifier','[ZoneTransfer]\r\nZoneId=3\r\n')
  }catch{fs.unlinkSync(target);throw reject()}
  console.log('RECEIVED '+JSON.stringify(target))
  socket.end('"SAVED"\n')
}
