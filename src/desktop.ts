import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {createInterface} from 'node:readline'
import {existsSync,mkdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {z} from 'zod'
import {randomUUID} from 'node:crypto'
import {waitWithSignal} from './surf/network.ts'
import {mediaSchema,networkGuard,type Media} from './edge.ts'
import {bookmarkPage,type Page} from './bookmarks.ts'

export const executable=(name:string)=>{
  const file=fileURLToPath(new URL('../player/'+name+'.exe',import.meta.url))
  return existsSync(file)?file:fileURLToPath(new URL('../dist/player/'+name+'.exe',import.meta.url))
}
export const childEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>
  /^(SystemRoot|windir|LOCALAPPDATA|APPDATA|USERPROFILE|TEMP|TMP|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|SystemDrive|COMSPEC|PATH)$/i.test(key)))

export function deployment(bot:string){
  try{
    const cfg=JSON.parse(readFileSync(join(bot,'config.json'),'utf8'))
    const x=cfg.worlds?.['desktop-pet']?.petX,port=cfg.web?.port
    return {pet:Number.isFinite(x)&&x>=0&&x<=1?x:.8,port:Number.isSafeInteger(port)&&port>0&&port<65536?port:17788}
  }catch{return {pet:.8,port:17788}}
}
const bounds=z.object({x:z.number().int(),y:z.number().int(),w:z.number().int(),h:z.number().int(),
  folded:z.boolean(),scale:z.number().int(),browser:z.number().int()})
export type Bounds=z.infer<typeof bounds>
type Args=Record<string,unknown>
const rpc=z.object({id:z.number().int(),method:z.enum(['state','notes','history','preview','organize','export','memory','memory-excerpts','memory-prepare','memory-cancel','memory-confirm','app-page','app-action','read','act','pin','preview-app','alarms','video','touch','picture',
  'music','capture','badge-dismiss','footprint','theme','album','photo','photo-import','photo-prepare','photo-cancel','photo-delete','photo-note',
  'bookmarks','qq-dismiss','qq-tray','stickers','sticker-picture','sticker-edit','sticker-prepare','sticker-cancel','sticker-delete']),arg:z.record(z.string(),z.unknown())})

export class Desktop {
  page?:Page
  get webOpen(){return !!this.guard}
  private child?:ChildProcessWithoutNullStreams
  private exiting?:Promise<void>
  private ready=false
  private wanted=false
  private position?:Bounds
  private guard?:ReturnType<typeof networkGuard>
  private waiting=new Map<string,(data?:Args)=>void>()
  private listeners=new Set<()=>void>()
  private markReady(){
    this.ready=true
    for(const notify of this.listeners)notify()
    this.listeners.clear()
  }
  private release(){
    for(const notify of this.listeners)notify()
    this.listeners.clear()
    const guard=this.guard
    this.guard=undefined
    if(this.page){
      this.page=undefined
      this.bookmarksChanged()
    }
    void guard?.then(g=>g.close()).catch(()=>{})
    for(const finish of this.waiting.values())finish()
    this.media()
  }
  leave(){
    if(this.guard)this.send({type:'edge-stop'})
    this.release()
  }
  async edge(action:Args,parent:AbortSignal){
    parent.throwIfAborted()
    if(!this.guard&&!['go','visual'].includes(String(action.kind)))throw Error('请先用 go 打开网页')
    this.open()
    const child=this.child
    if(this.position?.folded)this.command('unfold')
    if(!child||this.exiting)throw Error('需要 Windows 独立手机，请使用 page 文字阅读')
    const signal=AbortSignal.any([parent,AbortSignal.timeout(action.kind==='frame'?3500:21000)])
    const guard=this.guard??=networkGuard()
    let notify:(()=>void)|undefined
    try{
      const [net]=await waitWithSignal(Promise.all([guard,this.ready?Promise.resolve():new Promise<void>(resolve=>{
        this.listeners.add(notify=resolve)
      })]),signal)
      if(this.child!==child||!this.ready||guard!==this.guard||this.exiting||!child.stdin.writable)throw Error('手机已收起')
      const ticket=randomUUID()
      return await new Promise<Args>((resolve,reject)=>{
        const abort=()=>{if(action.kind!=='frame')this.send({type:'edge-cancel',ticket});this.waiting.get(ticket)?.()}
        this.waiting.set(ticket,data=>{
          this.waiting.delete(ticket)
          signal.removeEventListener('abort',abort)
          if(!data||data.error)reject(Error(typeof data?.error==='string'?data.error.slice(0,96):'本次浏览已停止'))
          else resolve(data)
        })
        signal.addEventListener('abort',abort,{once:true})
        this.send({type:'edge',ticket,action,proxy:net.server})
      })
    }finally{if(notify)this.listeners.delete(notify);if(action.kind==='visual'&&guard===this.guard)this.release()}
  }
  constructor(private bot:string,private root:string,private invoke:(method:string,arg:Args)=>Promise<unknown>,
              private dismiss:()=>void,private place:(pos:Bounds)=>void,private activity:()=>void,private media:(m?:Media)=>void,private toggle:(enabled:boolean)=>void,
              private bookmarksChanged:()=>void,private visited?:(title:string)=>void){}
  state(){return this.child?{pid:this.child.pid,ready:this.ready,...this.position}:null}
  send(event:Args){
    if(this.ready&&this.child?.stdin.writable&&!this.exiting)this.child.stdin.write(JSON.stringify(event)+'\n')
  }
  command(op:'scale'|'fold'|'unfold'|'night'|'day'){
    if(this.child?.stdin.writable&&!this.exiting)this.child.stdin.write(op+'\n')
  }
  open(){
    this.wanted=true
    if(this.child||this.exiting)return
    const bin=executable('PocketPhone')
    if(process.platform!=='win32'||!existsSync(bin))return
    const storage=join(this.root,'pocket','phone')
    mkdirSync(storage,{recursive:true})
    const child=this.child=spawn(bin,[storage,String(deployment(this.bot).pet)],{env:childEnv(),shell:false,stdio:'pipe'})
    child.stdin.on('error',()=>{})
    child.stderr.resume()
    child.once('error',()=>{this.wanted=false})
    createInterface({input:child.stdout}).on('line',line=>{
      if(child!==this.child||this.exiting||line.length>7000000)return
      let event
      try{event=JSON.parse(line)}catch{return}
      if(event?.type==='bounds'){
        const b=bounds.safeParse(event)
        if(b.success){
          this.position=b.data;this.place(b.data)
          if(b.data.folded){if(!b.data.browser)this.ready=false;this.leave()}
        }
      }else if(event?.type==='edge-result'){
        if(typeof event.ticket==='string')this.waiting.get(event.ticket)?.(event.data)
      }else if(event?.type==='edge-media'){
        if(this.guard)this.media(mediaSchema.safeParse(event.data).data)
      }else if(event?.type==='edge-page'){
        if(!this.guard)return
        this.page=bookmarkPage(event.data?.url,event.data?.title)
        this.bookmarksChanged()
        if(this.page)this.visited?.(this.page.title)
      }else if(event?.type==='edge-snap'){
        this.activity()
        void this.invoke('capture',{}).then(()=>this.send({type:'edge-saved'}),()=>this.send({type:'edge-saved',error:true}))
      }else if(event?.type==='edge-bookmark'){
        if(!this.page||!this.guard)return
        this.activity()
        void this.invoke('read',{kind:'bookmark',do:event.saved?'remove':'save'}).then(reply=>{
          if((reply as Args).failed)this.send({type:'edge-star',error:true})
        },()=>this.send({type:'edge-star',error:true}))
      }else if(event?.type==='edge-close')this.release()
      else if(event?.type==='cowatch')this.toggle(event.enabled===true)
      else if(event?.type==='dismiss'){this.wanted=false;this.dismiss()}
      else if(event?.type==='touch')this.activity()
      else if(event?.type==='ready')this.markReady()
      else{
        const request=rpc.safeParse(event)
        if(!request.success)return
        const {id,method,arg}=request.data
        this.markReady()
        if(!['state','sticker-picture','qq-tray','photo','footprint','theme'].includes(method))this.activity()
        this.invoke(method,arg).then(value=>{
          if(child===this.child)this.send({id,value})
        },()=>{if(child===this.child)this.send({id,error:method==='memory-confirm'?'未核实写入结果，请重读文件后核对':'操作未完成，请检查内容与状态'})})
      }
    })
    child.once('close',()=>{
      this.release()
      const again=this.wanted&&!!this.exiting
      this.child=undefined;this.position=undefined;this.ready=false;this.exiting=undefined
      if(again)this.open()
    })
  }
  async close(){
    this.wanted=false
    this.release()
    if(this.exiting)return this.exiting
    const child=this.child
    if(!child)return
    this.exiting=new Promise<void>(resolve=>child.once('close',()=>resolve()))
    if(child.stdin.writable)child.stdin.end('close\n')
    return this.exiting
  }
}
