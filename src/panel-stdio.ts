import {createInterface} from 'node:readline'
import type {SessionSource} from './session-sources.js'
import {usage,watchMeter} from './usage.js'

// Both frames may need the meter. Keep a single writer for its incremental cache.
export async function servePanel(interactive:boolean,quota?:(force:boolean)=>unknown,watch=false) {
  const controller=new AbortController()
  let wake:NodeJS.Timeout|undefined,lastRead=-Infinity,lastChange=-Infinity
  const changes=interactive&&watch?watchMeter(controller.signal,()=>{
    // A first edit after silence should not wait for the next periodic poll.
    const now=performance.now(),delay=now-lastChange>=2000?160:Math.max(160,2000-(now-lastRead))
    lastChange=now
    if(wake)return
    wake=setTimeout(()=>{
      wake=undefined
      if(changes?.size)console.log('sessions-changed')
    },delay).unref()
  }):undefined
  let writes=Promise.resolve()
  const meter=(sources:SessionSource[]=[])=>{
    const next=writes.then(()=>{
      clearTimeout(wake)
      wake=undefined
      lastRead=performance.now()
      return usage(undefined,Date.now(),sources,changes)
    })
    writes=next.then(()=>{},()=>{})
    return next
  }
  const load=async()=>{
    const {panelResolver}=await import('./panel-cache.js')
    const {panelPreviews,panelData,panelJSON}=await import('./panel.js')
    const resolve=panelResolver(),read=panelPreviews()
    return async()=>panelJSON(await panelData(undefined,true,true,true,resolve,read,interactive?meter:undefined))
  }
  let reader:ReturnType<typeof load>|undefined
  async function library() {
    try {
      const read=await (reader??=load())
      console.log('library\t'+await read())
    } catch {reader=undefined;console.log('library\tnull')}
  }
  let pending=Promise.resolve()
  const input=createInterface({input:process.stdin})
  input.once('close',()=>{clearTimeout(wake);controller.abort()})
  for await(const request of input) {
    if(request==='agy') {void quota?.(true);continue}
    if(request==='library') {
      pending=pending.then(library)
      // Existing clients rely on ordered replies. The HUD demultiplexes by frame type.
      if(!interactive) await pending
    } else if(request==='refresh') {
      void quota?.(false)
      try {console.log(JSON.stringify(await meter()))} catch {console.log('null')}
    }
  }
  await pending
}
