import {test} from 'node:test'
import assert from 'node:assert/strict'
import {antigravityAllowance, parseSystemProxy} from '../dist/antigravity-quota.js'

const now=Date.parse('2026-12-18T08:00:00Z')
const reset='2026-12-18T11:00:00Z'
const parse=groups=>antigravityAllowance({command:{name:'usage',data:{groups,description:'private'}},conversation_id:'private'},now)

test('agy usage converts both model groups, preserves zero and full windows, strips account data',()=>{
  const reading=parse([
    {name:'Gemini Models',buckets:[
      {window:'weekly',remaining_fraction:0.55,reset_time:reset,id:'private'},
      {window:'5h',remaining_fraction:0,reset_time:reset}]},
    {name:'Claude and GPT models',buckets:[
      {window:'weekly',remaining_fraction:0.625,reset_time:reset},
      {window:'5h',remaining_fraction:1}]}
  ])
  const resets_at=Date.parse(reset)/1000
  assert.deepEqual(reading,{state:'ready',snapshot:{observed_at:now,buckets:[
    {id:'gemini',name:'Gemini',windows:[{minutes:300,remaining:0,resets_at},{minutes:10080,remaining:0.55*100,resets_at}]},
    {id:'3p',name:'Claude / GPT',windows:[{minutes:300,remaining:100,resets_at:null},{minutes:10080,remaining:62.5,resets_at}]}
  ]}})
})

test('agy malformed or expired quota never produces a guessed balance or duplicate rows',()=>{
  const valid={window:'5h',remaining_fraction:0.25}
  const invalid=[null,{},...[-1,2,NaN,null,'0.5'].map(remaining_fraction=>({...valid,remaining_fraction})),
    ...['invalid',1,new Date(now).toISOString()].map(reset_time=>({...valid,reset_time})),{...valid,window:'unknown'}]
  const group={name:'Gemini Models',buckets:invalid}
  assert.deepEqual(parse([group,null,{name:'private',buckets:[valid]}]),{state:'unavailable'})
  assert.deepEqual(antigravityAllowance({usage:{total_tokens:0}},now),{state:'unsupported'})
  const good={...group,buckets:[...invalid,valid,valid]}
  assert.deepEqual(parse([good,good]).snapshot.buckets,[
    {id:'gemini',name:'Gemini',windows:[{minutes:300,remaining:25,resets_at:null}]}
  ])
})

test('parseSystemProxy extracts enabled macOS HTTP/HTTPS/SOCKS proxy settings',()=>{
  const scutil=`<dictionary> {
  HTTPEnable : 1
  HTTPPort : 7897
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 7897
  HTTPSProxy : 127.0.0.1
  SOCKSEnable : 1
  SOCKSPort : 7897
  SOCKSProxy : 127.0.0.1
}`
  assert.deepEqual(parseSystemProxy(scutil),{
    HTTPS_PROXY:'http://127.0.0.1:7897',
    https_proxy:'http://127.0.0.1:7897',
    HTTP_PROXY:'http://127.0.0.1:7897',
    http_proxy:'http://127.0.0.1:7897',
    ALL_PROXY:'socks5://127.0.0.1:7897',
    all_proxy:'socks5://127.0.0.1:7897'
  })
  assert.deepEqual(parseSystemProxy('<dictionary> {\n  HTTPEnable : 0\n  HTTPPort : 7897\n  HTTPProxy : 127.0.0.1\n}'),{})
})
