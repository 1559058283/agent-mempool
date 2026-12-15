import os from 'node:os'
import tls from 'node:tls'
import {randomBytes} from 'node:crypto'
import {createInterface} from 'node:readline'
import {a2a} from './a2a.js'
import {contextHeader} from './a2a-context.js'
import {redact} from './store.js'
import {inject} from './inject.js'
import {isIPv4} from 'node:net'

const protocol={minVersion:'TLSv1.2',maxVersion:'TLSv1.2',ciphers:'DHE-PSK-AES256-GCM-SHA384'} as const
const privateIP=(s:string)=>isIPv4(s)&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s)
const verify=(socket:tls.TLSSocket)=>socket.exportKeyingMaterial(4,'mempool-pair-v1',Buffer.alloc(0)).toString('hex')
const failed=()=>Error('连接已结束或未确认，请检查同一局域网、连接码和项目收件箱')
async function packet(ids:string[]){
  const cards=await a2a('preview','',ids) as {title:string,body:string}[]
  const text=redact(contextHeader+'\n\n'+cards.map(c=>'## '+c.title+'\n'+c.body).join('\n\n'))
  if(Buffer.byteLength(text)>14000)throw Error('笔记超过 14 KB，请减少选择')
  return text
}
function readLine(socket:tls.TLSSocket,limit:number){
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
async function offer(ids:string[],loopback:boolean){
  const host=loopback?'127.0.0.1':Object.entries(os.networkInterfaces())
    .filter(([name])=>/^(en\d+|eth\d+|wl\w+|enp\w+)$/.test(name))
    .flatMap(([,list])=>list??[]).find(n=>!n.internal&&privateIP(n.address))?.address
  if(!host)throw Error('请连接局域网后重试')
  const initial=await packet(ids),key=randomBytes(32)
  return new Promise<string>((resolve,reject)=>{
    const input=createInterface({input:process.stdin})
    const sockets=new Set<import('node:net').Socket>()
    let used=false,done=false
    const server=tls.createServer({...protocol,dhparam:'auto',handshakeTimeout:5000,
      pskCallback:(_,id)=>id==='mempool'?key:null},socket=>{
      if(used||done)return socket.destroy()
      used=true
      server.close()
      socket.on('error',()=>finish(false))
      socket.once('close',()=>finish(false))
      const pin=verify(socket)
      console.log('VERIFY '+pin)
      input.once('line',async line=>{
        try{
          if(line!=='SEND '+pin||await packet(ids)!==initial||done)return finish(false)
          const reply=readLine(socket,32)
          socket.write(JSON.stringify(initial)+'\n')
          finish(await reply==='RECEIVED')
        }catch{finish(false)}
      })
    })
    const timer=setTimeout(()=>finish(false),300000)
    function finish(ok:boolean){
      if(done)return
      done=true;clearTimeout(timer);input.close();process.stdin.pause()
      if(server.listening)server.close()
      for(const socket of sockets)socket.destroy()
      key.fill(0)
      if(ok)resolve('SENT')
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
      console.log('LINK mp1:'+host+':'+addr.port+':'+key.toString('base64url'))
    })
  })
}
export async function peer(action:string,ids:string[]=[],repo?:string,client?:string,loopback=false){
  if(process.env.MEMPOOL_COLLAB==='0')throw Error('协作插件已关闭')
  if(action==='offer')return offer(ids,loopback)
  if(action!=='join'||!repo||!client||!['codex','claude','antigravity','hermes','opencode'].includes(client))throw failed()
  const input=createInterface({input:process.stdin})
  const code=await new Promise<string>((resolve,reject)=>{
    input.once('line',resolve);input.once('close',()=>reject(failed()))
  })
  input.close();process.stdin.pause()
  const m=/^mp1:([\d.]+):([1-9]\d{3,4}):([\w-]{43})$/.exec(code)
  if(!m||!(privateIP(m[1])||loopback&&m[1]==='127.0.0.1')||+m[2]<1024||+m[2]>65535)throw failed()
  // Only the PSK cipher is negotiated. The random invitation authenticates both ends.
  const socket=tls.connect({...protocol,host:m[1],port:+m[2],rejectUnauthorized:false,
    pskCallback:()=>({identity:'mempool',psk:Buffer.from(m[3],'base64url')})})
  socket.on('error',()=>socket.destroy())
  socket.setTimeout(7000,()=>socket.destroy())
  socket.once('secureConnect',()=>{
    socket.setTimeout(300000)
    console.log('VERIFY '+verify(socket))
  })
  try{
    const text:unknown=JSON.parse(await readLine(socket,90000))
    if(typeof text!=='string'||!text.startsWith(contextHeader+'\n')||Buffer.byteLength(text)>14000)throw failed()
    await inject(repo,[],[],redact(text),undefined,false,{client})
    socket.end('RECEIVED\n')
    return 'RECEIVED'
  }catch{socket.destroy();throw failed()}
}
