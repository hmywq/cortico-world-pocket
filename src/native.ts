import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {z} from 'zod'

const alarm=z.object({id:z.string(),at:z.number(),setAt:z.number(),note:z.string(),daily:z.boolean(),clock:z.string().optional()})
export type Alarm=z.infer<typeof alarm>
export const alarmPath='/api/webui/providers/world:desktop-pet/panels/alarms/list'
const legacyAlarmPath='/api/webui/providers/world:coopanion/panels/alarms/list'
export const memoryPath='/api/webui/providers/memory:cormini/panels/workspace/'
export function safeMemoryPath(path:string){
  return path.length<=500 && !/[\u202a-\u202e\u2066-\u2069]/.test(path) && /\.(md|txt)$/i.test(path) && path.split('/').every(part=>!!part&&!/^[. ]|[:\\\x00-\x1f]|[ .]$/.test(part))
    && !/(?:password|凭据|密码|cookie|secret|token|私钥)/i.test(path)
}
const types=[
  {match:/^(?:constitution|soul|identity|rules|人格|人设|准则)\.(?:md|txt)$/i,category:'核心人格准则',impact:'这份准则决定说话风格与行为边界，改动可能影响人设稳定。'},
  {match:/^(?:partner|user|owner|profile|主人(?:档案|资料)?)(?:[./_-]|$)/i,category:'主人档案',impact:'称呼、偏好和重要约定可能随之改变，影响以后对主人的理解。'},
  {match:/^handoffs?\//i,category:'交接文档',impact:'下次对话可能漏掉未完成的事，影响前后文衔接。'},
  {match:/^logs?\//i,category:'日常日志',impact:'回顾这一天时，事件顺序与细节可能发生偏差。'},
  {match:/.*/,category:'长期记忆',impact:'之后检索这件事时，原来的细节和约定可能找不到。'}
]
export function memoryInfo(path:string){
  const {category,impact}=types.find(t=>t.match.test(path))!
  const name=path.split('/').at(-1)!.replace(/\.[^.]+$/,'')
  const stamp=category==='交接文档'&&/^(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d(?:\.\d+)?)Z$/.exec(name)
  if(stamp){
    const d=new Date(stamp[1]+':'+stamp[2]+':'+stamp[3]+'Z')
    if(Number.isFinite(d.getTime()))return {path,category,impact,title:(d.getMonth()+1)+'月'+d.getDate()+'日 '+d.toTimeString().slice(0,5)}
  }
  return {path,category,impact,title:/^[a-z_-]+$/i.test(name)?category:name.replaceAll('_',' ')}
}
const duplicate=/^[（(]\s*同样的一条共出现\s*\d+\s*次\s*[,，]\s*只留这一次\s*[）)]$/
export function summary(text:string){
  const handoff=/这一段已经过去了[，,]\s*只作参考/.test(text.slice(0,600))
  if(handoff){
    const topics:string[]=[]
    for(const raw of text.slice(0,96000).split(/\r?\n/)){
      const line=raw.trim()
      if(!line||/^(?:#|这一段已经过去了|里面是外来事件|…|\[blob|\[system|\[tool|\(共|[-=]{3})/i.test(line))continue
      const chat=line.match(/^(?:\[.{1,5}\]\s*)?mc_chat\s+(\{.*\})$/)
      let body=line
      if(chat){
        try{body=String(JSON.parse(chat[1]).text??'')}catch{continue}
      }else if(line.startsWith('【QQ'))body=line.replace(/^【QQ[^】]*】.*?\(QQ:\d+\)[：:]\s*(?:#-?\d+\s*)?/,'')
      else if(line.startsWith('minecraft.chat:'))body=line.replace(/^minecraft\.chat:\s*(?:\[[^\]]+\]\s*)*[^:：]+[:：]\s*/,'')
      else if(/^(?:\[|【|<|\{|[a-z_]+\.[a-z_]+:)/i.test(line))continue
      body=body.replace(/^[>+*-]+\s+/,'').replace(/\[blob [^\]]+\]|https?:\/\/\S+/g,'').replace(/\d{7,}/g,'…').trim()
      if(body.length<5||duplicate.test(body)||!/\p{Script=Han}/u.test(body)||/[{}]|(?:QQ|token)[:：]/i.test(body))continue
      topics.push(body)
      if(topics.length===3)break
    }
    if(topics.length)return Array.from(topics.join(' · ')).slice(0,64).join('')
    return '交接记录 · 展开查看事件详情'
  }
  const lines=text.slice(0,4000).replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\s*/,'')
    .replace(/^#{1,6}\s+.*$/gm,'').replace(/^\s*[>+\-\d.]+\s+/gm,'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/[*_\x60]/g,'')
    .split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!duplicate.test(l)&&!/^(?:这一段已经过去了[，,]\s*只作参考|里面是外来事件和工具调用与回执|[-=]{3,}$)/.test(l))
  return Array.from(lines.find(l=>/\p{Script=Han}/u.test(l))??lines[0]??'空白文档').slice(0,64).join('')
}
const pathRule=z.string().max(500).refine(safeMemoryPath)
const base={path:pathRule,baseRevision:z.string().regex(/^[\da-f]{64}$/)}
const change=z.discriminatedUnion('op',[
  z.strictObject({...base,op:z.literal('write'),content:z.string().refine(t=>!t.includes('\0')&&Buffer.byteLength(t)<=1024*1024)}),
  z.strictObject({...base,op:z.literal('remove')})
])
const confirmation=z.strictObject({token:z.uuid(),confirm:z.literal(true)})
export class Native {
  private pending?:{token:string,draft:z.infer<typeof change>,until:number,timer:NodeJS.Timeout}
  prepare(arg:unknown){
    const parsed=change.safeParse(arg)
    if(!parsed.success)throw Error('请重新打开原生文本，检查版本和文件大小（上限 1 MiB）')
    this.cancel()
    const token=randomUUID(),draft=parsed.data
    this.pending={token,draft,until:Date.now()+90000,timer:setTimeout(()=>this.cancel(token),90000).unref()}
    return {token,...memoryInfo(draft.path),op:draft.op,
      reason:draft.op==='remove'?'将从原生工作区移除整份文档。':draft.content.trim()?'将用当前编辑稿替换原文。':'将清空整份文档的内容。'}
  }
  cancel(token?:string){
    if(this.pending&&(token===undefined||token===this.pending.token)){
      clearTimeout(this.pending.timer)
      this.pending=undefined
    }
  }
  async confirm(arg:unknown,signal:AbortSignal){
    const check=confirmation.safeParse(arg),pending=this.pending
    if(!check.success||!pending||pending.token!==check.data.token||Date.now()>=pending.until)throw Error('确认已失效，请重新核对')
    this.cancel()
    const d=pending.draft
    const args=d.op==='write'?[d.path,d.content,d.baseRevision]:[d.path,d.baseRevision]
    const result=await this.rpc(memoryPath+d.op,args,signal)
    if(result?.ok===false&&result.conflict===true)return {ok:false,conflict:true}
    const out=z.object({ok:z.literal(true),result:z.string(),revision:z.string()}).parse(result)
    return {ok:true,revision:out.revision,committed:/\([a-f0-9]{6,64}\)/i.test(out.result)}
  }
  async excerpts(arg:unknown,signal:AbortSignal){
    const {paths,q}=z.strictObject({paths:z.array(pathRule).min(1).max(6),q:z.string().max(100).default('')}).parse(arg)
    const query=q.trim().toLowerCase()
    return Promise.all(paths.map(async path=>{
      try{
        const doc=await this.memory(path,signal)
        const content='content' in doc?doc.content:''
        const i=query?content.toLowerCase().indexOf(query):-1
        return {path,summary:summary(i<0?content:content.slice(Math.max(0,i-16),i+48)),matches:i>=0}
      }catch{return {path,summary:'暂时无法读取',matches:false}}
    }))
  }
  constructor(private origin:string,private botDir:string,private request:(url:string,opts:RequestInit)=>Promise<Response>=(url,opts)=>fetch(url,opts)){
    if(origin&&(!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)||Number(origin.split(':').at(-1))>65535))throw Error('只允许本机控制台')
  }
  private async rpc(path:string,args?:string[],parent?:AbortSignal,fallback?:string) {
    if(!this.origin)throw Error('未连接原生面板')
    const limit=AbortSignal.timeout(/\/(write|remove)$/.test(path)?15000:3000)
    const options:RequestInit={
      method:args?'POST':'GET',redirect:'error',signal:parent?AbortSignal.any([parent,limit]):limit,
      headers:args?{'content-type':'application/json',origin:this.origin}:undefined,
      body:args?JSON.stringify({args}):undefined
    }
    let response=await this.request(this.origin+path,options)
    if(!args&&response.status===404&&fallback){
      await response.body?.cancel()
      response=await this.request(this.origin+fallback,options)
    }
    if(!response.ok)throw Error('原生面板暂不可用，状态 '+response.status)
    return await response.json()
  }
  async petActive(signal:AbortSignal,directory?:(rows:unknown)=>void){
    if(!this.origin)return true // Offline figure lab, no console to consult.
    try{
      const data=await this.rpc('/api/worlds',undefined,AbortSignal.any([signal,AbortSignal.timeout(900)]))
      if(!signal.aborted)directory?.(data?.worlds)
      return Array.isArray(data?.worlds)&&data.worlds.some((w:{id:string,status:string})=>w.id==='desktop-pet'&&w.status==='active')
    }catch{if(!signal.aborted)directory?.([]);return false}
  }
  async emotion(signal:AbortSignal):Promise<unknown>{
    if(!this.origin)return
    try{
      const limit=AbortSignal.any([signal,AbortSignal.timeout(1500)])
      const active=await this.rpc('/api/worlds',undefined,limit)
      if(!active?.worlds?.some((w:{id:string,status:string})=>w.id==='emotion-memory'&&w.status==='active'))return
      return await this.rpc('/api/webui/providers/world:emotion-memory/panels/console/state',undefined,limit)
    }catch{return}
  }
  async stage(signal:AbortSignal){
    if(!this.origin)return
    try{
      const active=await this.rpc('/api/worlds',undefined,signal)
      if(!active?.worlds?.some((w:{id:string,status:string})=>w.id==='duo-stage'&&w.status==='active'))return
      const status=await this.rpc('/api/webui/providers/world:duo-stage/panels/stage/status',[],signal)
      if(!status?.connected||status.solo||status.portalStowed)return
      return z.object({role:z.enum(['host','guest']),stagePort:z.int().min(1).max(65535)}).parse(status)
    }catch{return}
  }
  async qqRoster(signal:AbortSignal):Promise<unknown>{
    return this.rpc('/api/webui/providers/world:qqbot/panels/roster/getRoster',[],AbortSignal.any([signal,AbortSignal.timeout(1200)]))
  }
  async alarms(signal?:AbortSignal) {
    const raw=await this.rpc(alarmPath,undefined,signal,legacyAlarmPath)
    const view=z.object({timezone:z.string(),alarms:z.array(alarm)}).parse(raw)
    let disk:Alarm[]=[]
    try {disk=z.object({alarms:z.array(alarm)}).parse(JSON.parse(await readFile(join(this.botDir,'alarms.json'),'utf8'))).alarms}
    catch { /* Unavailable or partial files never confirm a save. */ }
    return {timezone:view.timezone,items:view.alarms.map(row=>({...row,
      verified:disk.some(other=>row.id===other.id&&row.at===other.at&&row.setAt===other.setAt&&row.daily===other.daily&&row.note===other.note&&row.clock===other.clock)
    }))}
  }
  async memory(path?:string,signal?:AbortSignal){
    if(path!==undefined){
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
    return {items,rows:items.map(memoryInfo)}
  }
}
