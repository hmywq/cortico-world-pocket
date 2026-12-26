import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {z} from 'zod'

const alarm=z.object({id:z.string(),at:z.number(),setAt:z.number(),note:z.string(),daily:z.boolean(),clock:z.string().optional()})
export type Alarm=z.infer<typeof alarm>
export const alarmPath='/api/webui/providers/world:coopanion/panels/alarms/list'
export const memoryPath='/api/webui/providers/memory:cormini/panels/workspace/'
export function safeMemoryPath(path:string){
  return /\.(md|txt)$/i.test(path) && path.split('/').every(part=>!!part&&!/^[. ]|[:\\\x00-\x1f]|[ .]$/.test(part))
    && !/(?:password|凭据|密码|cookie|secret|token|私钥)/i.test(path)
}
export class Native {
  constructor(private origin:string,private botDir:string,private request:(url:string,opts:RequestInit)=>Promise<Response>=fetch){
    if(origin&&!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin))throw Error('只允许本机控制台')
  }
  private async rpc(path:string,args?:string[],parent?:AbortSignal) {
    if(!this.origin)throw Error('未连接原生只读面板')
    const limit=AbortSignal.timeout(3000)
    const response=await this.request(this.origin+path,{
      method:args?'POST':'GET',redirect:'error',signal:parent?AbortSignal.any([parent,limit]):limit,
      headers:args?{'content-type':'application/json',origin:this.origin}:undefined,
      body:args?JSON.stringify({args}):undefined
    })
    if(!response.ok)throw Error('原生面板暂不可用，状态 '+response.status)
    return await response.json()
  }
  async alarms(signal?:AbortSignal) {
    const view=z.object({timezone:z.string(),alarms:z.array(alarm)}).parse(await this.rpc(alarmPath,undefined,signal))
    let disk:Alarm[]=[]
    try {disk=z.object({alarms:z.array(alarm)}).parse(JSON.parse(await readFile(join(this.botDir,'alarms.json'),'utf8'))).alarms}
    catch { /* Unavailable or partial files never confirm a save. */ }
    return {timezone:view.timezone,items:view.alarms.map(row=>({...row,
      verified:disk.some(other=>row.id===other.id&&row.at===other.at&&row.setAt===other.setAt&&row.daily===other.daily&&row.note===other.note&&row.clock===other.clock)
    }))}
  }
  async memory(path?:string,signal?:AbortSignal){
    if(path){
      if(!safeMemoryPath(path))throw Error('仅允许查看公开的工作区文本')
      const data=z.object({path:z.string(),content:z.string(),revision:z.string()}).parse(await this.rpc(memoryPath+'read',[path],signal))
      if(data.path!==path)throw Error('返回路径不符')
      return {...data,items:[] as string[]}
    }
    const tree=await this.rpc(memoryPath+'tree',[],signal) as {nodes:unknown[]}
    const items:string[]=[]
    function walk(nodes:unknown[],depth=0) {
      if(depth>15 || !Array.isArray(nodes))return
      for(const item of nodes){
        const n=item as {type:string,path:string,children:unknown[]}
        if(n?.type==='dir')walk(n.children,depth+1)
        if(n?.type==='file'&&typeof n.path==='string'&&safeMemoryPath(n.path))items.push(n.path)
      }
    }
    walk(tree.nodes)
    return {items}
  }
}
