export function toolLabel(name:string,cmd:unknown) {
  if(name.endsWith('report_progress')) return
  if(/^(exec_command|Bash)$/.test(name)){
    const command=typeof cmd==='string'?cmd:''
    if(/^\s*(?:npm|pnpm|yarn) (?:run )?test\b|^\s*node --test\b/.test(command)) return '运行测试'
    if(/^\s*(?:npm|pnpm|yarn) (?:run )?build\b/.test(command)) return '编译项目'
    if(/^\s*(?:rg|grep|find)\s/.test(command)) return '检索代码'
    return '执行命令'
  }
  if(/^(Edit|Write|MultiEdit|apply_patch)$/.test(name)) return '编辑文件'
  if(/^(Glob|Grep)$/.test(name)) return '检索代码'
  if(name==='Read') return '读取文件'
  if(/memory_(search|wakeup|impact|read)$/.test(name)) return '查知识库'
  return '调用工具'
}
