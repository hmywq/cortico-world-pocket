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

export const webviewHelp='独立窗口启动失败，请检查 Microsoft Edge WebView2 运行时，或先用口袋手机面板。'
export const executable=(name:'PocketPhone'|'PocketPlayer',source=import.meta.url)=>{
  const compiled=new URL('../',source).pathname.endsWith('/dist/')
  return fileURLToPath(new URL((compiled?'../player/':'../dist/player/')+name+'.exe',source))
}
export const childEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>
  /^(SystemRoot|windir|LOCALAPPDATA|APPDATA|USERPROFILE|TEMP|TMP|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|SystemDrive|COMSPEC|PATH)$/i.test(key)))

export function deployment(bot:string){
  try{
    const cfg=JSON.parse(readFileSync(join(bot,'config.json'),'utf8').replace(/^\uFEFF/,''))
    const x=cfg.worlds?.['desktop-pet']?.petX,port=cfg.web?.port
    return {pet:Number.isFinite(x)&&x>=0&&x<=1?x:.8,port:port===undefined?17788:Number.isSafeInteger(port)&&port>0&&port<65536?port:null}
  }catch(error){return {pet:.8,port:(error as NodeJS.ErrnoException).code==='ENOENT'?17788:null}}
}
const bounds=z.object({x:z.number().int(),y:z.number().int(),w:z.number().int(),h:z.number().int(),
  folded:z.boolean(),handle:z.boolean().optional(),shown:z.boolean().optional(),scale:z.number().int(),browser:z.number().int(),shape:z.enum(['portrait','landscape','theater']).optional()})
export type Bounds=z.infer<typeof bounds>
type Args=Record<string,unknown>
const rpc=z.object({id:z.number().int(),method:z.enum(['state','notes','history','preview','organize','export','memory','memory-excerpts','memory-prepare','memory-cancel','memory-confirm','app-page','app-action','read','act','pin','preview-app','alarms','video','touch','picture',
  'focusGuard','companion','mood','arcade','cinema','catalog','layout','window','music','capture','badge-dismiss','footprint','theme','album','photo','photo-import','photo-prepare','photo-cancel','photo-delete','photo-note',
  'bookmarks','qq-dismiss','qq-tray','qq-phone','rhythm','interests','stickers','sticker-policy','sticker-import','sticker-duel',
  'sticker-picture','sticker-edit','sticker-prepare','sticker-cancel','sticker-delete']),arg:z.record(z.string(),z.unknown())})

const trajectory=z.object({kind:z.enum(['unfold','fold','resize-out','resize-in','peek','retract']),
  ms:z.number().int().nonnegative(),frames:z.number().int().nonnegative(),maxGap:z.number().int().nonnegative(),
  path:z.array(z.tuple([z.number(),z.number(),z.number()])).max(40)})
const focusReport=z.object({reason:z.enum(['clear','game','busy','work','unknown','manual']),quiet:z.boolean()})
export type FocusState=z.infer<typeof focusReport>&{enabled:boolean}
export class Desktop {
  private focus:FocusState={enabled:true,reason:'unknown',quiet:false}
  get focusGuard(){return this.focus}
  configureFocus(enabled:boolean){
    this.focus={enabled,reason:'unknown',quiet:enabled&&!!this.child}
    this.write(enabled?'guard-on':'guard-off')
    this.onFocus?.(this.focus)
    return this.focus
  }
  takeOver(){
    this.open(true)
    this.write('takeover')
  }
  page?:Page
  notice=''
  private lastFirstFrameMs?:number
  get webOpen(){return !!this.guard}
  private child?:ChildProcessWithoutNullStreams
  private exiting?:Promise<void>
  private ready=false
  private wanted=false
  private position?:Bounds
  private motions:z.infer<typeof trajectory>[]=[]
  private guard?:ReturnType<typeof networkGuard>
  private waiting=new Map<string,(data?:Args)=>void>()
  private listeners=new Set<()=>void>()
  private markReady(){
    this.notice=''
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
        if(action.kind==='go')this.lastFirstFrameMs=undefined
        this.send({type:'edge',ticket,action,proxy:net.server})
      })
    }finally{if(notify)this.listeners.delete(notify);if(action.kind==='visual'&&guard===this.guard)this.release()}
  }
  constructor(private bot:string,private root:string,private invoke:(method:string,arg:Args)=>Promise<unknown>,
              private dismiss:()=>void,private place:(pos:Bounds)=>void,private activity:()=>void,private media:(m?:Media,key?:string)=>void,private toggle:(enabled:boolean|'quiet'|'solo'|'together')=>void,
              private bookmarksChanged:()=>void,private visited?:(title:string)=>void,private notify?:(message:string)=>void,private mediaPort=0,private mount?:(folder:string)=>Promise<void>,private edgeClosed?:()=>void,private swap?:()=>Promise<void>,private onFocus?:(state:FocusState)=>void){}
  private unavailable(message:string){
    this.wanted=false
    if(this.notice!==message)this.notify?.(message)
    this.notice=message
  }
  state(){return this.child?{pid:this.child.pid,ready:this.ready,motions:this.motions,firstFrameMs:this.lastFirstFrameMs,...this.position}:null}
  send(event:Args){
    if(this.ready&&this.child?.stdin.writable&&!this.exiting)this.child.stdin.write(JSON.stringify(event)+'\n')
  }
  command(op:'scale'|'fold'|'night'|'day'|'portrait'|'landscape'|'theater'|'rotate'){
    this.write(op)
  }
  private write(op:string){
    if(this.child?.stdin.writable&&!this.exiting)this.child.stdin.write(op+'\n')
  }
  private manualReopen=false
  open(manual=false){
    this.wanted=true
    if(this.exiting){this.manualReopen||=manual;return}
    if(this.child)return
    const bin=executable('PocketPhone')
    if(process.platform!=='win32'||!existsSync(bin))return this.unavailable('找不到独立手机组件，请安装完整 Windows 版，或使用手机面板。')
    const storage=join(this.root,'pocket','phone')
    try{mkdirSync(storage,{recursive:true})}catch{return this.unavailable('手机存储不可用，请检查数据目录写入权限。')}
    this.motions=[]
    this.focus={enabled:this.focus.enabled,reason:'unknown',quiet:this.focus.enabled&&!manual}
    this.onFocus?.(this.focus)
    const child=this.child=spawn(bin,[storage,String(deployment(this.bot).pet),String(this.mediaPort),
      this.focus.enabled?'auto':'off',manual?'manual':'pet'],{env:childEnv(),shell:false,windowsHide:true,stdio:'pipe'})
    child.stdin.on('error',()=>{})
    child.stderr.resume()
    child.once('error',()=>this.unavailable(webviewHelp))
    createInterface({input:child.stdout}).on('line',line=>{
      if(child!==this.child||this.exiting||line.length>8500000)return
      let event
      try{event=JSON.parse(line)}catch{return}
      if(event?.type==='error')this.unavailable(webviewHelp)
      else if(event?.type==='focus'){
        const parsed=focusReport.safeParse(event)
        if(parsed.success&&this.focus.enabled===event.enabled){
          this.focus={enabled:event.enabled,...parsed.data}
          this.onFocus?.(this.focus)
        }
      }else if(event?.type==='motion'){
        const item=trajectory.safeParse(event)
        if(item.success)this.motions=this.motions.slice(-5).concat(item.data)
      }else if(event?.type==='bounds'){
        const b=bounds.safeParse(event)
        if(b.success){
          const changed=this.position?.folded!==b.data.folded
          this.position=b.data
          if(changed)this.place(b.data)
          this.send({type:'shape',shape:b.data.shape,scale:b.data.scale})
        }
      }else if(event?.type==='picked-movies'&&typeof event.folder==='string'){
        void this.mount?.(event.folder).then(()=>this.send({type:'movies'}),()=>this.send({type:'movies',error:true}))
      }else if(event?.type==='edge-ready'&&Number.isSafeInteger(event.elapsed))this.lastFirstFrameMs=event.elapsed
      else if(event?.type==='edge-result'){
        if(typeof event.ticket==='string')this.waiting.get(event.ticket)?.(event.data)
      }else if(event?.type==='edge-media'){
        if(this.guard)this.media(mediaSchema.safeParse(event.data).data,event.key)
      }else if(event?.type==='edge-page'){
        if(!this.guard)return
        this.page=bookmarkPage(event.data?.url,event.data?.title)
        this.bookmarksChanged()
        if(this.page)this.visited?.(this.page.title)
      }else if(event?.type==='cinema-action'){
        void this.invoke('cinema',{op:'chrome',action:event.op,key:event.key}).catch(()=>this.send({type:'window-error',message:'当前放映已切换，请重试'}))
      }else if(event?.type==='edge-swap'){
        void this.swap?.().catch(()=>this.send({type:'window-error',message:'未能切换片源，请回片库重试'}))
      }else if(event?.type==='edge-snap'){
        this.activity()
        void this.invoke('capture',{}).then(()=>this.send({type:'edge-saved'}),()=>this.send({type:'edge-saved',error:true}))
      }else if(event?.type==='edge-bookmark'){
        if(!this.page||!this.guard)return
        this.activity()
        void this.invoke('read',{kind:'bookmark',do:event.saved?'remove':'save'}).then(reply=>{
          if((reply as Args).failed)this.send({type:'edge-star',error:true})
        },()=>this.send({type:'edge-star',error:true}))
      }else if(event?.type==='edge-close'){this.release();this.edgeClosed?.()}
      else if(event?.type==='cowatch')this.toggle(event.mode==='solo'||event.mode==='together'||event.mode==='quiet'?event.mode:event.enabled===true)
      else if(event?.type==='dismiss'){this.wanted=false;this.dismiss()}
      else if(event?.type==='touch')this.activity()
      else if(event?.type==='user-touch')void this.invoke('touch',{}).catch(()=>{})
      else if(event?.type==='ready')this.markReady()
      else{
        const request=rpc.safeParse(event)
        if(!request.success)return
        const {id,method,arg}=request.data
        this.markReady()
        if(!['state','sticker-picture','qq-tray','photo','footprint','theme','layout','mood','companion','arcade'].includes(method))this.activity()
        this.invoke(method,arg).then(value=>{
          if(child===this.child)this.send({id,value})
        },err=>{
          const safe=method==='qq-phone'&&/^发图冷却中，还需 \d+ 秒$/.test(err?.message)
          if(child===this.child)this.send({id,error:safe?err.message:method==='memory-confirm'?'未核实写入结果，请重读文件后核对':'操作未完成，请检查内容与状态'})
        })
      }
    })
    child.once('close',()=>{
      if(this.wanted&&!this.exiting&&!this.ready&&!this.position?.folded)this.unavailable(webviewHelp)
      this.release()
      const again=this.wanted&&!!this.exiting
      this.child=undefined;this.position=undefined;this.ready=false;this.exiting=undefined
      const manual=this.manualReopen
      this.manualReopen=false
      this.focus={enabled:this.focus.enabled,reason:'unknown',quiet:false}
      if(again)this.open(manual)
      else this.onFocus?.(this.focus)
    })
  }
  async close(){
    this.wanted=false;this.manualReopen=false
    this.release()
    if(this.exiting)return this.exiting
    const child=this.child
    if(!child)return
    this.exiting=new Promise<void>(resolve=>child.once('close',()=>resolve()))
    if(child.stdin.writable)child.stdin.end('close\n')
    return this.exiting
  }
}
