import test from 'node:test'
import assert from 'node:assert/strict'
import {observe} from '../dist/turn-meter.js'

test('进度仅绑定当前轮，100% 仍等待真正完成',()=>{
  const state={}
  observe(state,'codex',{type:'event_msg',payload:{type:'task_started',turn_id:'t'}},1)
  function report(turn_id,percent){
    observe(state,'codex',{type:'response_item',payload:{type:'function_call',turn_id,
      name:'mcp__codex_pacer_progress__report_progress',arguments:JSON.stringify({percent})}},2)
  }
  observe(state,'codex',{type:'event_msg',payload:{type:'item_completed',turn_id:'t',item:{
    type:'McpToolCall',server:'pacer_progress',tool:'report_progress',status:'completed',arguments:{percent:72}
  }}},2)
  assert.equal(state.turn.percent,72)
  report('t',100)
  report('other',25)
  assert.equal(state.turn.percent,100)
  assert.equal(state.ending,undefined)
})

test('按会话计输出，工具中间步骤与取消不产生完成提示',()=>{
  for(const [id,events] of Object.entries({
    codex:[{type:'event_msg',payload:{type:'task_started',turn_id:'t'}},{type:'token_usage_record',payload:{turn_id:'t',turn_token_usage:{output_tokens:21}}},{type:'event_msg',payload:{type:'task_complete',turn_id:'t'}}],
    claude:[{type:'user',uuid:'t',message:{content:'hi'}},{type:'assistant',message:{id:'r',stop_reason:'tool_use',usage:{output_tokens:21}}},{type:'assistant',message:{id:'r',stop_reason:'end_turn',usage:{output_tokens:21}}}],
    deepseek:[{type:'turn/start',data:{turn:1}},{type:'assistant/message',data:{turn:1,step:0,usage:{outputTokens:21}}},{type:'turn/end',data:{turn:1,reason:{kind:'completed'}}}]
  })){
    const s={}
    observe(s,id,events[0],1000);observe(s,id,events[1],2000);observe(s,id,events[1],2000)
    assert.equal(s.turn.output,21);assert.equal(s.ending,undefined)
    observe(s,id,events[2],3000);assert.equal(s.ending.output,21);assert.equal(s.ending.at,3000)
  }
  const ag={}
  observe(ag,'antigravity',{type:'USER_INPUT',source:'USER_EXPLICIT',step_index:1},1)
  observe(ag,'antigravity',{type:'PLANNER_RESPONSE',source:'MODEL',status:'DONE',step_index:2,output_tokens:23},2)
  assert.equal(ag.turn.output,23);assert.equal(ag.answer,true);assert.equal(ag.ending,undefined)
  const s={}
  observe(s,'deepseek',{type:'turn/start',data:{turn:1}},1)
  observe(s,'deepseek',{type:'turn/end',data:{turn:1,reason:{kind:'error'}}},2)
  assert.equal(s.ending,undefined);assert.equal(s.turn,undefined)
})
