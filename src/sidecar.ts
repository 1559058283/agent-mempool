const ids=/\b(?:DA\d+_-?\d+(?:_[A-Za-z0-9]+)*|ERR\d+|(?:WF|ND)\d+|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:-[\w-]+)?|[a-f0-9]{7,40})\b/gi
const refs=/(?:[\w./-]+\.[A-Za-z][\w]+:\d+(?::\d+)?|(?:refs\/(?:heads|remotes)\/[^\s`"',;，。]+|\b(?:bugfix|fix|feature|feat|release|hotfix|test|dev|work)[-/][\w./-]+))/g
const state=/已回退|已推翻|未提交|未推送|未部署|未验收|未确认|共尝试\s*\d+\s*次|禁止|不能|不可重跑|二选一|只选一组|只取一份|互斥|尚未逐个完成|回查(?:一致|通过)/
export function sidecar(lines:string[]) {
  return lines.flatMap((text,i)=>{
    const keys=[...new Set([...text.matchAll(ids),...text.matchAll(/\b(?:WF|ND)\d+\b/gi),...text.matchAll(refs)].map(match=>match[0]))]
      .filter(value=>!/^\d{7,}$/.test(value) || value.length===24 || value.length===40)
    const pinned=state.test(text.replace(/[*_`]/g,''))
    return keys.length || pinned?[{line:i+1,keys,...(pinned?{quote:text}: {})}]:[]
  })
}
