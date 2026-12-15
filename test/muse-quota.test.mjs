import {test} from 'node:test'
import assert from 'node:assert/strict'
import {museAllowance} from '../dist/muse-quota.js'
test('Muse allowance exposes only remaining percentages and reset timestamps',()=>{
  const t=Date.now()
  const result=museAllowance({allowance:{tier:'private',window:{used_percent:100},weekly:{used_percent:16.5,resets_at_ms:t+1000}},email:'private'},t)
  assert.deepEqual(result,{state:'ready',snapshot:{observed_at:t,windows:[
    {minutes:0,remaining:0,resets_at:null},{minutes:10080,remaining:83.5,resets_at:(t+1000)/1000}
  ]}})
})
test('missing, invalid or expired periods never imply a depleted balance',()=>{
  for(const weekly of [{},{used_percent:-1},{used_percent:101},{used_percent:null},{used_percent:12,resets_at_ms:1}])
    assert.equal(museAllowance({weekly}).snapshot,undefined)
  assert.equal(museAllowance({weekly:{used_percent:0},as_of_ms:1}).state,'stale')
})
