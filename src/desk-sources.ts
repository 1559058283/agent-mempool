import {enabled} from './workbench.js'
import {teamActivity} from './team.js'
import type {LinkedTask} from './desk-tasks.js'

export function linkedTasks(){
  const items:LinkedTask[]=[]
  if(enabled())for(const job of teamActivity(true)){
    const state=job.stage==='attention'?'attention':job.stage==='done'?'done':'active'
    items.push({id:job.taskID,source:'team',title:job.session,updated:job.time,revision:job.taskVersion,
      state,label:state==='attention'?'需跟进':state==='done'?'协作完成':'协作中',detail:job.summary})
  }
  return {items,skipped:0}
}
