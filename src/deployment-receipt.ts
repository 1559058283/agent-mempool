export type Run = {id:string,run:string,pipeline:string,sha:string,ref:string}
type Step = {env_level:string,step_name:string,stepseq_id:string,step_id:string,status:string}

// A pipeline waiting for test acceptance is still "running" after the deployment has succeeded.
export function releaseStep(body:any, expected:Omit<Run,'ref'>) {
  const {data,step_status:steps}=body
  const desc=String(data?.pipeline_run_des).replace(/^\[AI-Triggered: true\] /,'')
  if(String(data?.id)!==expected.run || String(data?.pipeline_id)!==expected.pipeline ||
     desc!=='agent-mempool '+expected.id+' '+expected.sha || !Array.isArray(steps))
    return {state:'mismatch'} as const
  const release=steps.filter((s:Step)=>s.env_level==='test' && /^应用发布(-test)?$/.test(s.step_name))
  if(release.length!==1||steps.some((s:Step)=>s.env_level&&s.env_level!=='test'))return {state:'mismatch'} as const
  const [step]=release
  const failed=/fail|cancel|stop|abort|error|reject|timeout/i
  if(failed.test(data.pipeline_run_status)||steps.some((s:Step)=>failed.test(s.status)))return {state:'failed'} as const
  if(step.status!=='success')return {state:'waiting'} as const
  const acceptance=steps.some((s:Step)=>s.env_level==='test' && /-test-confirmButton$/.test(s.status))
  let at:number|undefined
  try {
    const end=JSON.parse(data.pipeline_run_status_times)[step.stepseq_id].steps[step.step_id].end_time
    if(Number.isSafeInteger(end)&&end>0&&end<1e11)at=end*1000
  } catch { /* Some runners omit per-step timings. */ }
  return {state:'deployed',acceptance,at} as const
}
