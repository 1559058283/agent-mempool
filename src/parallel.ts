// Half-open intervals. A join at the same millisecond as another start is sequential.
type Span={agent:string,label:string,start:number,end:number,track:number,event:number}
export type Parallel={start:number,end:number,overlap:number,peak:number,spans:Span[]}
export function markParallel(events:{agent?:string,label:string,started?:number,at?:number,live?:boolean,parallel?:Parallel,pending?:boolean}[]){
  const now=Date.now()
  for(const e of events)delete e.parallel
  // Use the same indices as the visible timeline, excluding planned steps.
  const visible=events.filter(e=>!e.pending)
  const spans=visible.flatMap((e,index)=>{
    const start=e.started,end=e.live?now:e.at
    if(!e.agent||start==null||end==null||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start)return []
    return [{index,agent:e.agent,label:e.label,start,end}]
  }).sort((a,b)=>a.start-b.start)
  let group:Parallel|undefined,first=0
  const tracks:number[]=[],owners:string[]=[]
  for(const {index,...span} of spans){
    if(!group||span.start>=group.end){
      group={start:span.start,end:span.end,peak:0,overlap:0,spans:[]}
      tracks.length=owners.length=0
      first=index
    }
    // Count only the union of simultaneous time, even with three or more workers.
    const active=tracks.filter(t=>t>span.start).sort((a,b)=>b-a)
    if(active.length)group.overlap+=Math.max(0,Math.min(active[0],span.end)-(active[1]??span.start))
    let track=tracks.findIndex((t,i)=>owners[i]===span.agent&&t<=span.start)
    if(track<0)track=tracks.findIndex(t=>t<=span.start)
    if(track<0)track=tracks.length
    owners[track]=span.agent
    tracks[track]=span.end
    group.spans.push({...span,track,event:index})
    group.peak=Math.max(group.peak,active.length+1)
    group.end=Math.max(group.end,span.end)
    if(index<first){delete visible[first].parallel;first=index}
    if(group.peak>1)visible[first].parallel=group
  }
}
