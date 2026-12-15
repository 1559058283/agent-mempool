// Public discovery has no shared invitation secret. Authenticate the ephemeral
// DHE channel by comparing its short authentication string on BOTH displays.
import tls from 'node:tls'
import {constants} from 'node:crypto'
import {createInterface} from 'node:readline'
import {lanHost,privateIP,protocol,readLine} from './peer.js'
import {bind} from './colleagues.js'

const options={...protocol,secureOptions:constants.SSL_OP_NO_TICKET}
const publicContext=Buffer.from('mempool-local-discovery-v1-public')
const valid=(s:string)=>/^MP-[0-9A-F]{6}$/.test(s)
const fail=()=>Error('附近连接未确认')
export async function nearby(name:string,join:boolean,loop=false){
  if(process.env.MEMPOOL_COLLAB==='0'||!valid(name))throw fail()
  const input=createInterface({input:process.stdin})
  const lines=input[Symbol.asyncIterator]()
  const read=async()=>{const item=await lines.next();if(item.done)throw fail();return item.value as string}
  let listener:tls.Server|undefined,channel:tls.TLSSocket|undefined
  const sockets=new Set<import('node:net').Socket>()
  const abort=new Promise<never>((_,reject)=>{input.once('close',()=>reject(fail()))})
  let timer:NodeJS.Timeout
  const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(fail()),300000)})
  async function pair(){
    let addr:string,port:number,remote:string
    if(join){
      const [ip,num,id]=(await read()).split(' ')
      if(!valid(id)||name===id||!(privateIP(ip)||loop&&ip==='127.0.0.1')||!/^\d{4,5}$/.test(num)||+num<1024||+num>65535)throw fail()
      addr=ip;port=+num;remote=id
      await new Promise<void>((resolve,reject)=>{
        channel=tls.connect({...options,host:addr,port,rejectUnauthorized:false,pskCallback:()=>({identity:'nearby-v1',psk:publicContext})},resolve)
        channel.setTimeout(8000,()=>channel?.destroy())
        channel.on('error',()=>reject(fail())).once('close',()=>reject(fail()))
      })
      channel!.write(name+'\n')
    }else{
      addr=lanHost(loop)
      await new Promise<void>((resolve,reject)=>{
        listener=tls.createServer({...options,dhparam:'auto',handshakeTimeout:5000,pskCallback:(_,id)=>id==='nearby-v1'?publicContext:null},s=>{
          if(channel||!(privateIP(s.remoteAddress??'')||loop&&s.remoteAddress==='127.0.0.1'))return s.destroy()
          channel=s;s.on('error',()=>s.destroy());s.setTimeout(8000,()=>s.destroy())
          listener!.close();resolve()
        })
        listener.maxConnections=4
        listener.on('connection',s=>{sockets.add(s);s.once('close',()=>sockets.delete(s))})
        listener.on('error',()=>reject(fail()))
        listener.listen(0,addr,()=>{
          const a=listener!.address()
          if(!a||typeof a==='string')return reject(fail())
          port=a.port;console.log('NEAR '+addr+' '+port)
        })
      })
      remote=await readLine(channel!,32)
      if(!valid(remote)||remote===name)throw fail()
    }
    const s=channel!
    s.setTimeout(120000,()=>s.destroy())
    const closed=new Promise<never>((_,reject)=>s.once('close',()=>reject(fail())))
    const pin=s.exportKeyingMaterial(5,'nearby-check-v1',Buffer.from(join?remote+name:name+remote)).toString('hex')
    console.log('REQUEST '+remote+' '+pin)
    const agreed=readLine(s,32)
    void agreed.catch(()=>{})
    // Only the sharing Mac's local confirmation can set the grant.
    const choice=await Promise.race([read(),closed])
    const all=!join && choice==='SHARE-ALL '+pin
    if(!all && choice!=='SEND '+pin)throw fail()
    s.write('OK\n')
    if(await agreed!=='OK'||s.destroyed)throw fail()
    bind(s,remote,join?'guest':'host',addr,port!,[],true,all)
    return all?'NEARBOUND-ALL':'NEARBOUND'
  }
  try{return await Promise.race([pair(),abort,timeout])}
  finally{
    clearTimeout(timer!);input.close();process.stdin.pause()
    if(listener?.listening)listener.close()
    channel?.end()
    for(const s of sockets)if(!channel||s.remotePort!==channel.remotePort)s.destroy()
  }
}
