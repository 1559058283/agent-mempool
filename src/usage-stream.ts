import type {ReadStream} from 'node:fs'

// Only these Codex envelopes have no meter fields. They can still mark a session active.
const passive=/^\{"timestamp":"[0-9T:.Z+-]+",(?:"ordinal":\d+,)?"type":"(?:compacted","payload":\{"message|world_state","payload":\{"full|response_item","payload":\{"type":"(?:reasoning|message|agent_message|additional_tools|compaction)|event_msg","payload":\{"type":"(item_completed))"/
const progress=Buffer.from('report_progress')

export async function codexMeterLines(stream:ReadStream,consume:(line:string)=>void) {
  let parts:Buffer[]=[]
  function emit(tail:Buffer) {
    const first=parts[0]??tail
    if(first.length>=256) {
      const match=passive.exec(first.toString('latin1',0,192))
      if(match&&(!match[1]||(!parts.length&&!tail.includes(progress)))) {
        consume(match[0])
        parts=[]
        return
      }
    }
    if(parts.length) {parts.push(tail);tail=Buffer.concat(parts);parts=[]}
    consume(tail.toString('utf8'))
  }
  for await(const chunk of stream) {
    // Match readline's CR, LF and CRLF boundaries. Empty records carry no meter data.
    for(let cr=chunk.indexOf(13);cr!==-1;cr=chunk.indexOf(13,cr+1)) chunk[cr]=10
    let from=0
    for(let end=chunk.indexOf(10);end!==-1;end=chunk.indexOf(10,from)) {
      if(end>from||parts.length) emit(chunk.subarray(from,end))
      from=end+1
    }
    if(from<chunk.length) parts.push(chunk.subarray(from))
  }
  if(parts.length) emit(Buffer.alloc(0))
}
