// One-hop discovery for existing pairs only. No names, binding IDs or notes on the wire.
import dgram from 'node:dgram'
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {privateIP} from './peer.js'

const group='239.255.77.88', port=49736
const allowed=(ip:string,local:string)=>local==='127.0.0.1'?ip===local:privateIP(ip)

function seal(key:Buffer,message:string){
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',key,iv)
  return Buffer.concat([iv,cipher.update(message),cipher.final(),cipher.getAuthTag()])
}
function open(key:Buffer,packet:Buffer){
  if(packet.length<29||packet.length>140)return ''
  try{
    const cipher=createDecipheriv('aes-256-gcm',key,packet.subarray(0,12))
    cipher.setAuthTag(packet.subarray(-16))
    return Buffer.concat([cipher.update(packet.subarray(12,-16)),cipher.final()]).toString()
  }catch{return ''}
}

export function respond(local:string,tcpPort:number,key:Buffer,active:()=>boolean){
  const socket=dgram.createSocket({type:'udp4',reuseAddr:true})
  let closed=false
  const close=()=>{if(!closed){closed=true;socket.close()}}
  socket.on('error',close)
  socket.on('message',(packet,from)=>{
    if(!allowed(from.address,local))return
    if(open(key,packet)!==`find/1/${from.address}/${from.port}`)return
    if(!active())return close()
    const nonce=packet.subarray(0,12).toString('hex')
    socket.send(seal(key,`here/1/${nonce}/${local}/${tcpPort}`),from.port,from.address)
  })
  socket.bind(port,()=>{
    try{socket.addMembership(group,local)}catch{close()}
  })
  return close
}

export function rediscover(local:string,key:Buffer){
  return new Promise<{host:string,port:number}|undefined>(resolve=>{
    const socket=dgram.createSocket('udp4')
    let finished=false
    const done=(result?:{host:string,port:number})=>{
      if(finished)return
      finished=true;clearTimeout(timer);socket.close();resolve(result)
    }
    const timer=setTimeout(()=>done(),1500)
    socket.on('error',()=>done())
    socket.bind(0,local,()=>{
      try{
        socket.setMulticastInterface(local)
        socket.setMulticastTTL(1)
        const packet=seal(key,`find/1/${local}/${socket.address().port}`)
        const nonce=packet.subarray(0,12).toString('hex')
        socket.on('message',(reply,from)=>{
          if(!allowed(from.address,local))return
          const prefix=`here/1/${nonce}/${from.address}/`
          const message=open(key,reply)
          const tcp=Number(message.slice(prefix.length))
          if(message.startsWith(prefix)&&Number.isInteger(tcp)&&tcp>=1024&&tcp<=65535)done({host:from.address,port:tcp})
        })
        socket.send(packet,port,group)
      }catch{done()}
    })
  })
}
