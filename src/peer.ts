import os from 'node:os'
import tls from 'node:tls'
import {randomBytes} from 'node:crypto'
import {createInterface} from 'node:readline'
import {a2a} from './a2a.js'
import {contextHeader} from './a2a-context.js'
import {redact} from './store.js'
import {inject} from './inject.js'
import {isIPv4} from 'node:net'

export const protocol={minVersion:'TLSv1.2',maxVersion:'TLSv1.2',ciphers:'DHE-PSK-AES256-GCM-SHA384'} as const
export const privateIP=(s:string)=>isIPv4(s)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s)
const verify=(socket:tls.TLSSocket)=>socket.exportKeyingMaterial(4,'mempool-pair-v1',Buffer.alloc(0)).toString('hex')
const failed=()=>Error('连接已结束或未确认，请检查同一局域网、连接码和项目收件箱')
async function packet(ids:string[]){
  const cards=await a2a('preview','',ids) as {title:string,body:string}[]
  const text=redact(contextHeader+'\n\n'+cards.map(c=>'## '+c.title+'\n'+c.body).join('\n\n'))
  if(Buffer.byteLength(text)>14000)throw Error('笔记超过 14 KB，请减少选择')
  return text
}
export function readLine(socket:tls.TLSSocket,limit:number){
  return new Promise<string>((resolve,reject)=>{
    let buf=''
    const close=()=>reject(failed())
    socket.once('close',close)
    socket.setEncoding('utf8')
    function data(chunk:string){
      buf+=chunk
      if(Buffer.byteLength(buf)>limit)return socket.destroy()
      if(buf.includes('\n')){
        socket.off('data',data);socket.off('close',close)
        resolve(buf.trim())
      }
    }
    socket.on('data',data)
  })
}
export function lanHost(loopback:boolean){
  const host=loopback?'127.0.0.1':Object.entries(os.networkInterfaces())
    .filter(([name])=>/^(en\d+|eth\d+|wl\w+|enp\w+|(?:Ethernet|Wi-Fi|以太网|WLAN)(?: \d+)?)$/i.test(name))
    .flatMap(([,list])=>list??[]).find(n=>!n.internal&&privateIP(n.address))?.address
  if(!host)throw Error('请连接局域网后重试')
  return host
}
async function offer(ids:string[],loopback:boolean,label?:string,persistent=false,allNotes=false){
  const host=lanHost(loopback)
  const api=label?await import('./colleagues.js'):undefined
  const initial=api?JSON.stringify(allNotes?[]:api.scope(ids)):await packet(ids),key=randomBytes(32)
  let port=0
  return new Promise<string>((resolve,reject)=>{
    const input=createInterface({input:process.stdin})
    const sockets=new Set<import('node:net').Socket>()
    let used=false,done=false
    const server=tls.createServer({...protocol,dhparam:'auto',handshakeTimeout:5000,
      pskCallback:(_,id)=>id===(persistent?'mempool-persistent':label?'mempool-bind':'mempool')?key:null},socket=>{
      if(used||done)return socket.destroy()
      used=true
      server.close()
      socket.on('error',()=>finish(false))
      socket.once('close',()=>finish(false))
      const pin=verify(socket)
      console.log('VERIFY '+pin)
      input.once('line',async line=>{
        try{
          if(line!=='SEND '+pin||(api?JSON.stringify(allNotes?[]:api.scope(ids)):await packet(ids))!==initial||done)return finish(false)
          if(api&&label){
            const ack=readLine(socket,32)
            socket.write('BIND\n')
            if(await ack!=='BOUND'||done)return finish(false)
            api.bind(socket,label,'host',host,port,JSON.parse(initial),persistent,allNotes)
            return finish(true)
          }
          const reply=readLine(socket,32)
          socket.write(JSON.stringify(initial)+'\n')
          finish(await reply==='RECEIVED')
        }catch{finish(false)}
      })
    })
    const timer=setTimeout(()=>finish(false),900000)
    function finish(ok:boolean){
      if(done)return
      done=true;clearTimeout(timer);input.close();process.stdin.pause()
      if(server.listening)server.close()
      for(const socket of sockets)socket.destroy()
      key.fill(0)
      if(ok)resolve(persistent?'PERSISTENT':label?'BOUND':'SENT')
      else reject(failed())
    }
    input.once('close',()=>finish(false))
    server.maxConnections=5
    server.on('connection',s=>{sockets.add(s);s.once('close',()=>sockets.delete(s))})
    server.on('error',()=>finish(false))
    server.listen(0,host,()=>{
      if(done){server.close();return}
      const addr=server.address()
      if(!addr||typeof addr==='string')return finish(false)
      port=addr.port
      console.log((persistent?'LINK mp3:':label?'LINK mp2:':'LINK mp1:')+host+':'+addr.port+':'+key.toString('base64url'))
    })
  })
}
function joinFailure(reason:string){
  return Object.assign(failed(),{joinReason:reason})
}
export async function peer(action:string,ids:string[]=[],repo?:string,client?:string,loopback=false,session?:string){
  if(process.env.MEMPOOL_COLLAB==='0')throw Error('协作插件已关闭')
  const pairing=action==='invite-all'||action==='invite'||action==='invite-persistent'||action==='connect'
  const label=pairing?(await import('./colleagues.js')).nickname(repo??''):undefined
  if(action==='invite-all')return offer([],loopback,label,true,true)
  if(action==='invite'||action==='invite-persistent')return offer(ids,loopback,label,action==='invite-persistent')
  if(action==='offer')return offer(ids,loopback)
  if(!pairing&&(action!=='join'||Boolean(repo)===Boolean(session)||!client||!['codex','claude','antigravity','hermes','opencode'].includes(client)))throw failed()
  const input=createInterface({input:process.stdin})
  const code=await new Promise<string>((resolve,reject)=>{
    input.once('line',resolve);input.once('close',()=>reject(failed()))
  })
  input.close();process.stdin.pause()
  const persistent=code.startsWith('mp3:')
  if(pairing ? !persistent&&!code.startsWith('mp2:') : !code.startsWith('mp1:'))throw joinFailure('CODE')
  const m=/^mp[123]:([\d.]+):([1-9]\d{3,4}):([\w-]{43})$/.exec(code)
  if(!m||!(privateIP(m[1])||loopback&&m[1]==='127.0.0.1')||+m[2]<1024||+m[2]>65535)throw joinFailure('CODE')
  // Only the PSK cipher is negotiated. The random invitation authenticates both ends.
  const socket=tls.connect({...protocol,host:m[1],port:+m[2],rejectUnauthorized:false,
    pskCallback:()=>({identity:persistent?'mempool-persistent':pairing?'mempool-bind':'mempool',psk:Buffer.from(m[3],'base64url')})})
  let reason='HANDSHAKE'
  const timer=setTimeout(()=>{reason='TIMEOUT';socket.destroy()},7000)
  socket.once('close',()=>clearTimeout(timer))
  socket.on('error',(e:NodeJS.ErrnoException)=>{
    if(e.code==='ECONNREFUSED')reason='REFUSED'
    if(['EHOSTUNREACH','ENETUNREACH','ETIMEDOUT'].includes(e.code??''))reason='TIMEOUT'
    socket.destroy()
  })
  socket.once('secureConnect',()=>{
    clearTimeout(timer)
    reason='WAIT'
    socket.setTimeout(900000,()=>socket.destroy())
    console.log('VERIFY '+verify(socket))
  })
  try{
    const line=await readLine(socket,90000)
    reason="STORE"
    if(label){
      if(line!=='BIND')throw failed()
      const api=await import('./colleagues.js')
      api.bind(socket,label,'guest',m[1],+m[2],[],persistent)
      socket.end('BOUND\n')
      return persistent?'PERSISTENT':'BOUND'
    }
    const text:unknown=JSON.parse(line)
    if(typeof text!=='string'||!text.startsWith(contextHeader+'\n')||Buffer.byteLength(text)>14000)throw failed()
    if(session) {
      await (await import('./direct.js')).sendDirect(client!,session,text)
      socket.end('RECEIVED\n')
      return 'DIRECT'
    }
    await inject(repo!,[],[],redact(text),undefined,false,{client})
    socket.end('RECEIVED\n')
    return 'RECEIVED'
  }catch(error){
    socket.destroy()
    const busy=(error as NodeJS.ErrnoException).code==='EEXIST'||(error as Error).message?.includes('已有待接收')
    throw joinFailure(busy?'BUSY':reason)
  }
}
