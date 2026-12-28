export const str={type:'string',minLength:1}
export function tool(name:string,description:string,properties:Record<string,object>,required:string[]) {
  return {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}}
}

export type Plugin={
  tools:ReturnType<typeof tool>[]
  invoke:(name:string,args:any,meta?:Record<string,unknown>)=>Promise<unknown>
}

export function registry(plugins:Plugin[]) {
  const handlers=new Map<string,Plugin['invoke']>()
  const tools=plugins.flatMap(plugin=>plugin.tools.map(spec=>{
    if(handlers.has(spec.name)) throw Error('重复 MCP 工具 '+spec.name)
    handlers.set(spec.name,plugin.invoke)
    return spec
  }))
  return {tools,handlers}
}
