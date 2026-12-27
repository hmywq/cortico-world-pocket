import type {WorldDefinition} from 'cortico/world.ts'
import type {OutputTap,RunPhase,ToolDef,ToolSpec,World,WorldHost,WorldStreamSocket,WorldWebUiDecl} from 'cortico/core/types.ts'
import {existsSync,mkdirSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {z} from 'zod'
import {Cowatch,type Progress} from './cowatch.ts'
import {edgeOps,edgeAction,edgeView,decodeShot,type Media} from './edge.ts'
import type {BlobInput} from 'cortico/core/types.ts'
import {Desktop,deployment} from './desktop.ts'
import {viewer,type Inspect} from './vision.ts'
import {Gesture} from './gesture.ts'
import {VideoWindow,play,command,type Player} from './player.ts'
import {PhoneApps} from './apps.ts'
import {QqStage,qqTool} from './qq.ts'
export {slots,type PhoneApp} from './apps.ts'
import {Music} from './music.ts'
import {ecology,labels,type Activity} from './footprint.ts'
import {Album,readImage} from './album.ts'
import {Notes} from './notes.ts'
import {biliHome,bookmarkAction,bookmarkPage,openBookmark,playerUrl,videoUrl,type Page} from './bookmarks.ts'
import {Stickers} from './stickers.ts'
import {Native} from './native.ts'
import {Reader,receipt} from './reader.ts'
import {createPhone} from '../integrations/figure-shared/pocket-prop.js'
import {estimateTokens} from './surf/snapshots.ts'

const folder=dirname(fileURLToPath(import.meta.url))
const prompt=join(folder,existsSync(join(folder,'../ENV_PROMPT.md'))?'..':'../..','ENV_PROMPT.md')
const spec:ToolSpec[]=[{name:'pocket_use',tags:['act','write','read'],description:'手机。open 可带 app，state 查看，close 收起。按屏上提示调用，参数放 args。',
  parameters:{type:'object',additionalProperties:false,required:['op'],properties:{
    op:{type:'string'},app:{type:'string'},args:{type:'object',additionalProperties:true}}}}]
const request=z.strictObject({op:z.string().min(1),app:z.string().min(1).optional(),args:z.record(z.string(),z.unknown()).optional()})
interface Config {enabled:boolean,consoleUrl:string,hidePrivate?:boolean,galleryDir?:string}
type Context={cfg:Config,dataDir:string,botDir:string}
type Args=Record<string,unknown>
type Payload=Record<string,unknown>
const simple=z.strictObject({kind:z.enum(['state','notes','alarms']),id:z.number().int().positive().optional(),
  q:z.string().max(120).optional(),archived:z.boolean().optional(),offset:z.number().int().nonnegative().optional()})
const uiOnly=z.union([z.strictObject({op:z.literal('close')}),z.strictObject({op:z.literal('open'),app:z.string().optional()})])
export class PocketWorld implements World {
  readonly id='pocket'
  readonly apps=new PhoneApps((app,action)=>{
    if(!this.life)return
    if(!app){
      this.send({type:'apps',apps:this.apps.list()})
      if(!this.apps.has(this.phone.state().app)&&this.phone.state().app!=='video')this.present('home','open')
    }else this.present(app,action)
  })
  private present(app:string,action='open'){
    this.phone.open(app,'',!!this.player.state())
    this.display(app,{action})
  }
  private record(kind:Activity,title=''){
    try{
      if(this.db?.footprint.add(kind,title,this.ctx.cfg.hidePrivate)&&kind!=='qq')this.send({type:'footprint'})
    }catch{/* Optional local history must never interrupt another tool. */}
  }
  private cues=new Map<string,number>()
  private badge?:{kind:Activity,label:string,until:number,star:boolean}
  private badgeTimer?:NodeJS.Timeout
  private clearBadge(){
    clearTimeout(this.badgeTimer)
    if(!this.badge)return
    this.badge=undefined
    this.send({type:'badge'})
    this.syncGesture()
    if(!this.qq.state()&&this.phone.state().phase==='rest')void this.desktop?.close()
  }
  private ambient(name:string,raw:string,complete:boolean){
    if(this.apps.mapped(name)||name!=='starpost_use'&&!name.startsWith('feast_'))return
    const life=this.life
    const kind=ecology(name,raw,this.ctx.cfg.hidePrivate)
    if(complete)this.cues.set(name,(this.cues.get(name)??0)+1)
    else if(this.cues.get(name)){
      this.cues.set(name,this.cues.get(name)!-1)
      return
    }
    if(!kind)return
    queueMicrotask(()=>{
      if(!life||life.signal.aborted)return
      this.record(kind)
      const {phase,pinned,mode}=this.phone.state()
      if(phase==='putting'||pinned||this.player.state()||this.mobile||this.desktop?.webOpen||['sleep','hidden','drag'].includes(mode))return
      const star=name==='starpost_use'
      if(!star&&this.badge?.star)return
      this.badge={kind,label:labels[kind],until:Date.now()+(star?12500:60000),star}
      if(star&&!this.qq.state()){this.desktop?.open();this.desktop?.command('unfold')}
      this.syncGesture()
      this.send({type:'badge',badge:this.badge})
      clearTimeout(this.badgeTimer)
      this.badgeTimer=setTimeout(()=>this.clearBadge(),star?12500:60000).unref()
    })
  }
  private gesture:Gesture
  private player:Player
  private inspect?:Inspect
  private watchJob?:AbortController
  private title=''
  private desktop?:Desktop
  // QQ shares the figure lease, never the phone's app, receipts or model screen.
  private qq=new QqStage((show,opening)=>{
    const {phase,mode,pinned}=this.phone.state()
    if(show&&(!this.life||pinned||this.player.state()||this.mobile||this.desktop?.webOpen||phase==='putting'||['drag','hidden','sleep'].includes(mode))){
      this.qq.clear()
      return
    }
    if(show&&opening){
      this.desktop?.open()
      this.desktop?.command('unfold')
    }
    this.syncGesture()
    this.send({type:'qq',show})
    if(!show&&phase==='rest'&&!this.badge?.star)void this.desktop?.close()
  },signal=>this.native.qqRoster(signal),()=>this.host)
  private host?:WorldHost
  private lastDisplay?:Payload
  private standalone=false
  private nextCheck=0
  private modeTimer?:NodeJS.Timeout
  private touchTimer?:NodeJS.Timeout
  private sequence=0
  private frameCount=0
  private mobile?:Media
  private article?:Page
  private get currentPage(){
    if(this.desktop?.webOpen)return this.desktop.page
    const video=this.player.state()
    if(video)return bookmarkPage(videoUrl(video.bvid,video.page),this.title||video.bvid)
    return this.article
  }
  private bookmarksChanged=()=>{
    if(!this.db)return
    const page=this.desktop?.page
    if(page)this.desktop?.send({type:'edge-star',saved:!!this.db.bookmarks.find(page.url)})
    this.send({type:'bookmarks'})
  }
  private browsing?:AbortController
  private together=new Cowatch(()=>this.host,signal=>this.frame(signal,true),
    (bv,p,s,signal)=>this.reader.nearby(bv,p,s,signal),enabled=>{
      this.desktop?.send({type:'edge-mode',enabled})
      this.player.mode?.(enabled)
      this.send({type:'cowatch',enabled})
    },(bv,p,s,signal)=>this.reader.danmaku(bv,p,s,signal))
  private mode(enabled:boolean){
    if(enabled&&!this.progress())throw Error('请先打开视频')
    this.together.set(enabled)
  }
  private toggle=(enabled:boolean)=>{
    try{this.mode(enabled)}catch{this.together.set(false)}
  }
  private seenVideo=''
  private sample=()=>{
    const media=this.progress()
    if(media&&!media.paused&&!media.ended&&media.currentTime&&media.frames){
      const key=media.bvid+':'+media.page+':'+(media.bvid?'':media.title)
      if(key!==this.seenVideo){
        this.seenVideo=key
        const known=this.music?.page()
        const title=known?.results.find(t=>t.bvid===media.bvid)?.title??known?.favorites.find(t=>t.bvid===media.bvid)?.title
        this.record('video',title??(/External Player|嵌入式外链播放器/.test(media.title)?'B 站视频':media.title))
      }
    }
    if(!this.watchJob&&!this.capturing)this.together.pulse(this.progress())
  }
  private onMedia=(media?:Media)=>{
    if(this.mobile&&!media){
      this.watchJob?.abort()
      this.together.set(false)
    }
    if(!media&&this.mobile)this.seenVideo=''
    this.mobile=media
    if(media)this.sample()
  }
  private async frame(signal:AbortSignal,auto=false){
    if(!this.mobile||!this.desktop)return this.player.frame(signal,auto)
    return decodeShot(await this.desktop.edge({kind:'frame',on:auto},signal))
  }
  private syncGesture(){
    const {phase,app}=this.phone.state()
    const visible=phase==='rest'?this.qq.state()?.app??(this.badge?.star?'starpost':''):phase==='putting'?'':app
    const target=this.life&&!this.standalone?visible:''
    this.gesture.sync(target,!!target)
    if(!visible||!this.life){
      clearInterval(this.modeTimer);this.modeTimer=undefined
    }else if(!this.modeTimer&&this.ctx.cfg.consoleUrl){
      const refresh=()=>{if(this.life&&Date.now()>=this.nextCheck)void this.checkPet(this.life)}
      refresh()
      this.modeTimer=setInterval(refresh,15000).unref()
    }
  }
  readonly phone=createPhone((state:{phase:string,app:string,owned:boolean,mode:string})=>{
    const active=state.phase!=='rest'&&state.phase!=='putting'
    this.syncGesture()
    if(!active||state.app!=='browser'){
      this.browsing?.abort()
      this.desktop?.leave()
      if((!active||state.app!=='video')&&this.together.state().enabled)this.together.set(false)
    }
    if(!active){
      // A pose change at rest (e.g. pet_move_to) does not dismiss the overlay.
      if(state.phase==='putting'||['drag','hidden','sleep'].includes(state.mode)){this.qq.clear();this.clearBadge()}
      if(this.player.state()&&this.life)void this.player.close().catch(()=>this.host?.log.warn('等待播放窗退出'))
      if(this.music?.state().track)void this.music.close().catch(()=>{})
      this.watchJob?.abort()
      this.reading?.abort();this.lastDisplay=undefined;this.article=undefined
      clearInterval(this.touchTimer);this.touchTimer=undefined
      if(!this.qq.state()&&!this.badge?.star)void this.desktop?.close()
    }else if(state.phase==='drawing'||state.phase==='using'){
      this.desktop?.open()
      this.trackMovement()
    }
    this.send({type:'phone',state})
  })
  private music?:Music
  private album!:Album
  private db?:Notes
  private stickers?:Stickers
  private life?:AbortController
  private running:string[]=[]
  private sockets=new Set<WorldStreamSocket>()
  private listeners=new Set<(event:Payload)=>void>()
  private native:Native
  private seq=0
  private reading?:AbortController
  private pendingPlan?:number
  constructor(private ctx:Context,private reader=new Reader(),createPlayer:(root:string,closed:()=>void)=>Player=
    (root,closed)=>new VideoWindow(root,closed),inspect?:Inspect){
    this.inspect=inspect
    this.native=new Native(ctx.cfg.consoleUrl==='auto'?'http://127.0.0.1:'+deployment(ctx.botDir).port:ctx.cfg.consoleUrl,ctx.botDir)
    this.gesture=new Gesture(ctx.dataDir)
    this.player=createPlayer(ctx.dataDir,()=>{
      this.watchJob?.abort()
      this.together.set(false)
      this.seenVideo='';this.title=''
      if(this.phone.state().app==='video'||this.phone.state().owned)this.phone.close()
      this.send({type:'video',open:false})
    })
    this.player.listen?.(this.sample,this.toggle,()=>this.capture(this.life!.signal))
  }
  async start(_host:WorldHost){
    if(this.life)return
    this.host=_host
    this.inspect??=viewer(this.ctx.botDir,_host)
    if(_host.modelFacts&&process.platform==='win32'){
      this.desktop=new Desktop(this.ctx.botDir,this.ctx.dataDir,(method,arg)=>this.panel(method,arg),
        ()=>{this.clearBadge();this.qq.clear();this.phone.close();this.watchJob?.abort();void this.player.close().catch(()=>this.host?.log.warn('播放窗未及时退出'))},position=>{this.player.dock?.(position);if(position.folded)this.together.set(false)},()=>this.phone.touch(),this.onMedia,this.toggle,this.bookmarksChanged,title=>{if(!/^B 站 · BV/.test(title))this.record('browser',title)})
    }
    const path=join(this.ctx.dataDir,'pocket')
    mkdirSync(path,{recursive:true})
    this.album=new Album(this.ctx.dataDir,this.ctx.cfg.galleryDir)
    this.db=new Notes(join(path,'notes.sqlite'))
    this.music=new Music(new VideoWindow(this.ctx.dataDir,()=>this.music?.ended(),true),this.reader,this.db,data=>{
      if(!this.life)return
      if((data as Args).status==='playing')this.phone.touch()
      this.send({type:'music',data})
    },name=>this.record('music',name))
    this.stickers=new Stickers(this.ctx.dataDir,this.ctx.botDir,this.db)
    this.life=new AbortController()
    await this.checkPet(this.life)
  }
  private async checkPet(life:AbortController){
    this.nextCheck=Date.now()+14000
    const standalone=!await this.native.petActive(life.signal)
    if(life.signal.aborted||standalone===this.standalone)return
    this.standalone=standalone
    this.syncGesture()
    if(standalone){
      clearInterval(this.touchTimer);this.touchTimer=undefined
      this.phone.pose('idle')
    }else{
      const state=this.phone.state()
      if(state.held&&state.phase!=='putting')this.trackMovement()
    }
  }
  async stop(){
    this.life?.abort(); this.life=undefined; this.seq++
    this.cues.clear();this.clearBadge();this.qq.stop()
    this.together.set(false);this.reader.clear()
    this.reading?.abort();this.reading=undefined;this.running=[];this.pendingPlan=undefined
    this.phone.reset();this.phone.pin(false);this.phone.pose('idle')
    for(const s of this.sockets)s.close('已停止')
    this.sockets.clear();this.listeners.clear()
    this.apps.reset()
    this.native.cancel()
    const stickers=this.stickers;this.stickers=undefined
    await stickers?.close()
    const music=this.music;this.music=undefined
    this.db?.close();this.db=undefined
    await Promise.all([this.player.close(),this.desktop?.close(),music?.close()])
    this.desktop=undefined;this.host=undefined
  }
  private trackMovement(){
    const store=this.host?.store
    if(this.standalone||!store||this.touchTimer)return
    let cursor:number
    try{cursor=store.latestCursor()}catch{return}
    this.touchTimer=setInterval(()=>{
      try{
        const end=store.latestCursor()
        if(end===cursor)return
        const touched=store.range({fromCursor:cursor+1,toCursor:end,source:'desktop-pet',limit:8})
        cursor=end
        if(touched.some(e=>e.type==='desktop-pet.touch'&&['throw','drop'].includes(String((e.meta?.touch as Args)?.kind))))this.phone.close()
      }catch{clearInterval(this.touchTimer);this.touchTimer=undefined}
    },450).unref()
  }
  private stagesQq(name:string){
    return qqTool(name)&&(name==='qq_reminder'||!this.apps.mapped(name))
  }
  outputTap():OutputTap{
    return {externalizes:()=>false,onAbort:()=>this.qq.clear(),onEvent:e=>{
      if(!this.life)return
      // Core ends the model round before dispatching non-eager tools.
      if(e.type==='response.created'){this.qq.clearPending();this.cues.clear()}
      if(e.type==='response.output_item.added'&&e.item?.type==='function_call'&&this.stagesQq(e.item.name))
        return this.qq.begin(e.item.name,e.item.id,e.item.arguments??'',this.ctx.cfg.hidePrivate)
      if(e.type==='response.function_call_arguments.delta')return this.qq.delta(e.item_id,e.delta)
      if(e.type!=='response.output_item.done'||e.item?.type!=='function_call')return
      if(e.item.status==='completed')this.ambient(e.item.name,e.item.arguments,true)
      if(this.stagesQq(e.item.name)){
        if(e.item.status!=='completed')return this.qq.clearPending()
        return this.qq.capture(e.item.name,e.item.arguments,this.ctx.cfg.hidePrivate,e.item.id)
      }
      if(!['pet_say','pet_act'].includes(e.item.name))return
      try{
        const a=JSON.parse(e.item.arguments)
        const actions=e.item.name==='pet_act'?[a.actions].flat():String(a.script??'').match(/[【<＜][^】>＞\n]{1,32}[】>＞]/g)?.flatMap(x=>x.slice(1,-1).split(/[,，\s]+/))
        for(const word of actions??[]){
          if(['pocketoff','放手机'].includes(word)){this.qq.clear();this.phone.close()}
          if(['pocket','掏手机'].includes(word)&&this.phone.state().phase==='rest')this.phone.open('home','打开手机')
        }
      }catch{}
    }}
  }
  private display(app:string,details:Payload={}){
    if(['rest','putting'].includes(this.phone.state().phase))return
    this.lastDisplay={type:'display',app,sequence:++this.sequence,...details}
    this.send(this.lastDisplay)
  }
  subscribe(listener:(event:Payload)=>void){ this.listeners.add(listener);return ()=>this.listeners.delete(listener) }
  private send(event:Payload){
    this.desktop?.send(event)
    for(const listener of this.listeners){try{listener(event)}catch{this.listeners.delete(listener)}}
    for(const s of this.sockets){try{if(s.open)s.send(JSON.stringify(event))}catch{this.sockets.delete(s)}}
  }
  private get store(){if(!this.db)throw Error('手机未启动');return this.db}
  onRunPhase(phase:RunPhase){
    if(!this.life)return
    if(['idle','delivering','backoff','handoff'].includes(phase.state))this.qq.clearPending()
    const previous=this.running.slice()
    this.running=[...phase.running]
    // A figure can briefly move without ending an active app or stopping its player.
    if(!this.standalone&&this.running.includes('pet_move_to')&&!this.phone.state().held)this.phone.pose('walk')
    else if(previous.includes('pet_move_to'))this.phone.pose('idle')
    for(const name of this.running){
      const i=previous.indexOf(name)
      if(i>=0){previous.splice(i,1);continue}
      if(name==='pet_move_to')continue
      if(name.startsWith('alarm_'))this.seq++
      const app=this.apps.mapped(name)
      this.ambient(name,'',false)
      if(['alarm_set','alarm_cancel'].includes(name))this.record('clock')
      if(app==='memory'&&/^(?:write|edit|append|move|delete)_file$/.test(name))this.record('memory')
      if(this.stagesQq(name)){
        const life=this.life
        if(['qq_send','qq_poke','qq_forward_by_id'].includes(name)){
          setImmediate(()=>{if(!life.signal.aborted)this.record('qq')})
        }
        this.qq.start(name,app==='clock'?'clock':'qq')
        continue
      }
      if(app==='memory'||app==='clock')this.present(app,name)
      else if(app)this.apps.present(app,name)
    }
    for(const name of previous)if(qqTool(name))this.qq.finish(name)
    if(previous.some(n=>this.apps.mapped(n)==='memory')&&!this.running.some(n=>this.apps.mapped(n)==='memory')&&this.phone.state().app==='memory'){
      this.phone.open('memory','同步原生记忆目录',!!this.player.state())
      this.display('memory',{action:'refresh'})
    }
    if(previous.some(n=>n.startsWith('alarm_'))&&!this.running.some(n=>n.startsWith('alarm_'))){
      const life=this.life, seq=++this.seq
      queueMicrotask(async()=>{
        if(life.signal.aborted||this.phone.state().app!=='clock')return
        try{
          const {items}=await this.native.alarms(life.signal)
          if(seq!==this.seq||life.signal.aborted||this.phone.state().app!=='clock')return
          const count=items.filter(a=>a.verified).length
          this.phone.open('clock','已核对 '+count+' 项',!!this.player.state())
          this.send({type:'alarms',items})
        }catch{if(seq===this.seq&&!life.signal.aborted&&this.phone.state().app==='clock')this.phone.open('clock','未核实保存结果')}
      })
    }
  }
  envPromptVars(){return {}}
  tools():ToolDef[]{
    return [{...spec[0],interruptible:true,handler:async(input,ctx)=>{
      const parsed=request.safeParse(input)
      const invalid={text:'{"ok":false,"error":"请按当前屏幕提示操作"}',failed:true as const}
      if(!parsed.success)return invalid
      const {op,app,args={}}=parsed.data
      if(Object.hasOwn(args,'kind')||Object.hasOwn(args,'op')||Object.hasOwn(args,'app'))return invalid
      const owner=op==='capture'&&app==='browser'?'browser':this.apps.owner(op)
      const extension=app&&this.apps.has(app)&&app!=='home'&&!this.apps.builtin(app)
      if(op!=='open'&&op!=='state'&&op!=='close'&&!extension&&(!owner||app&&app!==owner))return invalid
      if(op==='open'&&Object.keys(args).length||['state','close'].includes(op)&&(app||Object.keys(args).length))return invalid
      let reply
      if(op==='open')reply=await this.execute('act',{op,app:app??'home'},ctx.signal)
      else if(extension)reply=await this.execute('app',{op,app,args},ctx.signal)
      else if(['play','close','save','rename'].includes(op))reply=await this.execute('act',{op,...args},ctx.signal)
      else reply=await this.execute('read',{kind:op,...args},ctx.signal)
      const {text,failed,blobs}=reply
      return {text,...(blobs?{blobs}:{}),...(failed?{failed:true as const}:{})}
    }}]
  }
  private async screen(signal:AbortSignal):Promise<Payload>{
    const {phase,app}=this.phone.state()
    if(phase==='rest'||phase==='putting')return {ok:true,phase:'rest'}
    if(app==='home'){
      const list=this.apps.list()
      const labels=list.map(a=>a.id+' '+a.name)
      return {ok:true,apps:estimateTokens(JSON.stringify(labels))<185?labels:list.map(a=>a.id)}
    }
    const id=app==='video'?'browser':app
    const builtin=this.apps.builtin(id)
    if(!builtin)return {ok:true,app:id,...await this.apps.page(id,signal)}
    if(id==='memory')return {ok:true,app:id,mode:'主人面板查改，桌宠沿用原生记忆工具'}
    const video=id==='browser'?this.progress():null
    if(video)return {ok:true,app:id,video:{...video,title:video.title.slice(0,30)},cowatch:this.together.state().enabled,
      actions:{capture:'保存到相册',watch:'当前帧',cowatch:'on',bookmark:'do:save/remove/list',...(this.mobile?{wide:'on',snapshot:'编号',tap:'id',leave:'退出网页'}:{close:'关闭播放'})}}
    return {ok:true,app:id,actions:builtin.actions,...(id==='notes'?{rev:this.store.rev}:{}),
      ...(id==='about'?{name:this.store.name}:{})}
  }
  private progress():Progress|null{
    if(this.mobile){
      const {bvid,page,seconds,duration,title,frames,paused,ended}=this.mobile
      return {bvid,page,title,currentTime:seconds,duration,frames,paused,ended}
    }
    const current=this.player.state()
    if(!current)return null
    const {bvid,page,media}=current
    const m=media&&'seconds' in media?media:null
    return {bvid,page,title:this.title||m?.title||bvid,currentTime:m?.seconds,duration:m?.duration,paused:m?.paused,ended:m?.ended,frames:m?.frames}
  }
  private capturing=false
  private async capture(signal:AbortSignal,manual=false){
    if(this.capturing||this.watchJob)throw Error('正在读取画面')
    const page=manual&&this.desktop?.webOpen&&!this.mobile
    if(page&&(!this.desktop?.page||this.ctx.cfg.hidePrivate))throw Error('当前网页不允许抓拍')
    if(!page&&this.progress()?.currentTime==null)throw Error('请先打开可播放的视频')
    this.capturing=true
    this.together.cancel()
    try{
      const frame=page?decodeShot(await this.desktop!.edge({kind:'still'},signal),1150000):await this.frame(signal)
      try{
        signal.throwIfAborted()
        const photo=await this.album.add(frame.jpeg,'jpeg',!page)
        this.record(page?'collect':'album')
        this.send({type:'captured'})
        return {ok:true,album:true,at:photo.at}
      }finally{frame.jpeg.fill(0)}
    }finally{this.capturing=false}
  }
  private async watch(parent:AbortSignal){
    if(this.watchJob||this.capturing)throw Error('正在看本次画面')
    const current=this.progress()
    if(!current||current.currentTime==null)throw Error('还没有可读的播放画面')
    this.together.cancel()
    const job=this.watchJob=new AbortController()
    const signal=AbortSignal.any([job.signal,parent,AbortSignal.timeout(34000)])
    try{
      this.display('browser',{action:'watch',label:'正在看这一帧'})
      const shot=await this.frame(signal)
      this.frameCount++
      try{
        const near=current.bvid?this.reader.nearby(current.bvid,current.page,shot.seconds,AbortSignal.any([signal,AbortSignal.timeout(4200)])).catch(()=>''):''
        const seen=await this.inspect!(shot,signal)
        const captions=await near
        signal.throwIfAborted()
        return {ok:true,...current,currentTime:shot.seconds,frameBytes:shot.jpeg.length,source:shot.source,...seen,captions:captions||'此处未取得独立字幕'}
      }finally{shot.jpeg.fill(0)}
    }catch{
      throw Error(signal.aborted?'本次看画面已取消或超时':'未能核实当前画面，请稍后再看，勿凭简介猜测')
    }finally{this.watchJob=undefined}
  }
  async execute(api:'act'|'read'|'app',args:Args,parent?:AbortSignal) {
    let cap=200
    let blobs:BlobInput[]|undefined
    let projected:Payload|undefined
    let result:Payload
    let failed=false
    const life=this.life
    try{
      if(!life)throw Error('手机未启动')
      const db=this.store
      const signal=parent?AbortSignal.any([life.signal,parent]):life.signal
      signal.throwIfAborted()
      const book=api==='read'&&args.kind==='bookmark'?bookmarkAction.safeParse(args):undefined
      if(book&&!book.success)throw Error('请使用 save、remove、list 或 open 和对应参数')
      if(book?.data?.do==='open'){
        const id=book.data.id
        const item=id===0?biliHome:db.bookmarks.list().find(b=>b.id===id)
        if(!item)throw Error('未找到公开书签')
        args=openBookmark(item,!!this.desktop)
      }
      if(api==='app'){
        const app=String(args.app)
        const page=await this.apps.page(app,signal,String(args.op),args.args)
        this.present(app,String(args.op))
        result={ok:true,app,...page}
      }else if(api==='act'){
        if(args.op==='rename'){
          if(Object.keys(args).length!==2)throw Error('只需要名称')
          const name=db.rename(args.name)
          this.send({type:'name',name})
          this.present('about','rename')
          result={ok:true,name}
        }else if(args.op==='play'){
          const p=play.safeParse(args)
          if(!p.success)throw Error('请提供 BV 号和有效分 P')
          this.reading?.abort()
          this.together.set(false);this.title=''
          this.phone.open('video','准备播放 · P'+p.data.page,true)
          this.display('browser',{action:'play',bvid:p.data.bvid,part:p.data.page})
          await this.player.open(p.data.bvid,p.data.page)
          const current=this.player.state()
          if(current)void this.reader.read({kind:'info',bvid:p.data.bvid},AbortSignal.any([life.signal,AbortSignal.timeout(4800)])).then(info=>{
            if(this.player.state()===current){
              this.title=info.title
              if(this.phone.state().app==='video')this.display('browser',{action:'play',bvid:current.bvid,part:current.page,label:this.title})
            }
          }).catch(()=>{})
          if(signal.aborted){await this.player.close();signal.throwIfAborted()}
          this.phone.open('video','一起看 B 站 · P'+p.data.page,true)
          this.send({type:'video',open:true})
          result={ok:true,window:'opened',bvid:p.data.bvid,page:p.data.page}
        }else if(args.op==='save'){
          const before=db.rev
          const saved=db.mutate(args)
          if(saved.rev>before)this.record('notes')
          result={ok:true,...saved}
          this.phone.open('notes','已保存便签',!!this.player.state())
        }else{
          const parsed=uiOnly.safeParse(args)
          if(!parsed.success)throw Error('只允许打开、播放、收起或保存')
          if(parsed.data.op==='open'){
            const app=parsed.data.app??'home'
            if(!this.apps.has(app))throw Error('应用未安装')
            this.phone.open(app,'打开手机',!!this.player.state())
            this.desktop?.command('unfold')
            this.display(app,{action:'open'})
          }
          else {this.clearBadge();this.qq.clear();this.reading?.abort();this.watchJob?.abort();this.phone.close();await Promise.all([this.player.close(),this.desktop?.close()])}
          result=await this.screen(signal)
        }
      }else if(book?.data&&book.data.do!=='open'){
        const a=book.data,books=db.bookmarks
        if(a.do==='list'){
          const all=[biliHome,...books.list()]
          const items=all.slice(a.offset,a.offset+6).map(({id,title})=>({id,title:Array.from(title).slice(0,18).join('')}))
          const next=a.offset+items.length
          result={ok:true,items,...(next<all.length?{next}:{})}
        }else{
          const page=this.currentPage
          if(a.do==='save'){
            if(!page)throw Error('请先打开公开页面或视频')
            result={ok:true,id:await books.save({...page,title:a.title??page.title},signal)}
          }else{
            const id=a.id??(page&&books.find(page.url))
            if(!id)throw Error('请指定收藏编号或打开已收藏的页面')
            books.remove(id);result={ok:true,removed:id}
          }
          this.bookmarksChanged()
        }
      }else if(args.kind==='pick'){
        const {items,files}=await this.stickers!.pick(args)
        signal.throwIfAborted()
        this.phone.open('stickers','正在挑表情包',!!this.player.state())
        this.desktop?.command('unfold')
        this.display('stickers',{action:'pick',files})
        result={ok:true,items,...(!items.length?{hint:'没有匹配的表情，可换个词或不带条件试试'}:{})}
      }else if(args.kind==='cowatch'){
        const data=z.strictObject({kind:z.literal('cowatch'),on:z.boolean()}).parse(args)
        this.mode(data.on)
        result={ok:true,...this.together.state()}
      }else if(edgeOps.has(String(args.kind))){
        const action=edgeAction(args)
        if(!this.desktop)throw Error('需要 Windows 独立手机。可用 page、bili、search 阅读')
        if(['drag','hidden','sleep'].includes(this.phone.state().mode))throw Error('请在桌宠停稳后打开')
        if(action.kind==='leave'){
          this.browsing?.abort();this.desktop.leave()
          result={ok:true}
        }else{
          if(this.player.state())throw Error('独立播放中，请先 close 再打开网页')
          this.reading?.abort()
          this.article=undefined
          this.phone.open('browser','手机浏览')
          this.display('browser',{action:'web'})
          this.browsing?.abort()
          const operation=this.browsing=new AbortController()
          const browsing=AbortSignal.any([signal,operation.signal])
          let response=await this.desktop.edge(action,browsing)
          if(action.kind==='tap'&&response.card){
            const id=await this.reader.resolveCard(response,browsing)
            if(!this.desktop||this.phone.state().app!=='browser'||this.phone.state().phase==='putting')throw Error('已离开浏览器')
            response=await this.desktop.edge({kind:'go',url:playerUrl(id)},browsing)
          }
          const reply=edgeView.parse(response)
          const elements=reply.elements
          if(reply.notice){failed=true;result={ok:false,error:reply.notice}}
          else result={ok:true,...reply}
          cap=600
          if(elements)while(elements.length&&estimateTokens(JSON.stringify(result))>cap)elements.pop()
        }
      }else if(args.kind==='song'){
        const a=z.strictObject({kind:z.literal('song'),do:z.enum(['search','play','next','pause','resume','list','stop']),q:z.string().optional(),bvid:z.string().optional()}).parse(args)
        const {kind,do:op,...params}=a
        if(['sleep','hidden','drag'].includes(this.phone.state().mode)&&!['stop','pause'].includes(op))throw Error('请在桌宠停稳后打开')
        this.present('music')
        const data=await this.music!.run({op,...params},signal)
        this.send({type:'songs',search:op==='search'})
        result={ok:true,status:data.status,items:(op==='search'?data.results:data.favorites).map(({title,bvid})=>({bvid,title:title.slice(0,28)}))}
      }else if(args.kind==='capture'){
        if(Object.keys(args).length!==1)throw Error('抓拍只接受当前视频')
        result=await this.capture(signal)
      }else if(args.kind==='watch'){
        if(Object.keys(args).length!==1)throw Error('watch 仅查看本机当前播放窗')
        cap=800
        result=await this.watch(signal)
      }else if(['state','notes','alarms'].includes(String(args.kind))){
        const parsed=simple.safeParse(args)
        if(!parsed.success)throw Error('不支持的读取参数')
        const a=parsed.data
        if(a.kind==='state')result=await this.screen(signal)
        else if(a.kind==='notes'){
          this.phone.open('notes','翻阅便签',!!this.player.state())
          if(a.id){
            const n=db.get(a.id)
            result={ok:true,rev:db.rev,id:n.id,text:n.text.slice(a.offset??0)}
          }else result={ok:true,rev:db.rev,items:db.list(a.q,a.archived,a.offset,5).map(n=>({id:n.id,text:n.text.slice(0,35),pinned:n.pinned}))}
        }else{
          this.phone.open('clock','同步原生闹钟',!!this.player.state())
          this.display('clock',{action:'alarm_list'})
          const {items,timezone}=await this.native.alarms(signal)
          result={ok:true,timezone,items:items.slice(a.offset??0).map(a=>({...a,note:a.note.slice(0,30)}))}
        }
      }else {
        if(['drag','hidden','sleep'].includes(this.phone.state().mode))throw Error('请在桌宠停稳后阅读')
        this.reading?.abort()
        this.browsing?.abort();this.desktop?.leave()
        this.article=undefined
        const request=this.reading=new AbortController()
        const combined=AbortSignal.any([signal,request.signal])
        this.phone.open('browser','正在查阅',true)
        const params={kind:args.kind,q:args.q,bvid:args.bvid,url:args.url}
        this.display('browser',{action:'loading',params})
        try{
          const {projection,attachment,...page}=await this.reader.read(args,combined,this.desktop?async(url,page,signal)=>{
            const data=await this.desktop!.edge({kind:'visual',url,page},signal)
            return {bytes:decodeShot(data,1150000).jpeg,pages:z.number().int().positive().parse(data.pages),title:String(data.title??'')}
          }:undefined)
          if(page.kind==='page')this.record('browser',page.title)
          projected=projection
          if(attachment)blobs=[attachment]
          combined.throwIfAborted()
          if(typeof page.bvid==='string')this.article=bookmarkPage(videoUrl(page.bvid,Number(page.page)||1),page.title)
          else if(page.kind==='page'&&page.pageRef)this.article=bookmarkPage(this.reader.pageUrl(page.pageRef),page.title)
          cap=800
          result={ok:true,...page}
        }finally{
          if(this.reading===request){
            this.reading=undefined
            if(this.phone.state().app==='browser'){
              if(combined.aborted)this.phone.close()
              else this.phone.open('browser','查看结果',!!this.player.state())
            }
          }
        }
      }
    }catch(error){
      failed=true
      if(args.op==='play'&&!this.player.state()&&this.phone.state().app==='video')this.phone.open('browser','未能打开播放窗')
      const message=api==='app'?'应用暂未完成操作，请核对动作和参数':error instanceof Error?error.message:'操作未完成'
      result={ok:false,error:(/ENOENT|EACCES|fetch failed|ECONNREFUSED|SQLITE|[A-Z]:\\/i.test(message)?'资料暂不可用，请核对连接和权限':message).slice(0,120)}
    }
    // UI owns the full result. The model gets a bounded and separately projected view.
    const text=receipt(failed?result:projected??result,cap)
    const reply={text,failed,bytes:Buffer.byteLength(text),tokens:estimateTokens(text)}
    if(life===this.life && life){
      this.send({type:'receipt',...reply})
      if(!failed&&projected)this.display('browser',{action:'result',page:result,params:args})
      if(!failed&&args.kind==='watch')this.display('browser',{action:'seen',label:result.description})
      if(failed&&args.kind!=='bookmark'&&this.phone.state().app==='browser'&&!this.reading)this.display('browser',{action:'error',label:result.error})
      if(!failed&&(args.op==='save'||args.kind==='notes'))this.display('notes',{id:result.id,query:args.q,action:args.op??args.kind})
    }
    return {...reply,data:result,blobs:failed?undefined:blobs}
  }
  async panel(method:string,arg:Args={}):Promise<unknown>{
    const db=this.store
    switch(method){
      case 'state':return {standalone:this.standalone,name:db.name,apps:this.apps.list(),rev:db.rev,phone:this.phone.state(),undo:db.canUndo,video:this.player.state(),progress:this.progress(),
        desktop:this.desktop?.state(),cowatch:this.together.state(),framesRequested:this.frameCount,display:this.lastDisplay,qq:this.qq.state(),badge:this.badge}
      case 'badge-dismiss':this.clearBadge();return true
      case 'footprint':return db.footprint.list(arg,this.ctx.cfg.hidePrivate)
      case 'theme':{
        const value=db.theme(arg)
        this.desktop?.command(value.mode==='dark'?'night':'day')
        if(Object.keys(arg).length)this.send({type:'theme'})
        return value
      }
      case 'album':return this.album.list(arg)
      case 'photo':return this.album.photo(arg.id)
      case 'photo-import':{
        const {bytes,format}=readImage(z.strictObject({image:z.string()}).parse(arg).image)
        const item=await this.album.add(bytes,format,false)
        this.record('collect');return item
      }
      case 'photo-prepare':return this.album.prepare(arg.id)
      case 'photo-cancel':this.album.cancel();return true
      case 'photo-delete':return this.album.remove(arg)
      case 'photo-note':{
        const a=z.strictObject({id:z.string(),caption:z.string().trim().max(240),requestId:z.string().uuid()}).parse(arg)
        const photo=await this.album.photo(a.id)
        const saved=db.mutate({op:'save',rev:db.rev,requestId:a.requestId,category:'相册',
          text:(a.caption||photo.source)+'\n'+photo.source+' · '+new Date(photo.at).toLocaleString('zh-CN')},photo.id)
        this.record('notes')
        return saved
      }
      case 'qq-dismiss':this.qq.clear();return true
      case 'qq-tray':return this.stickers!.tray(this.qq.state()?.sticker)
      case 'bookmarks':{
        const page=this.currentPage
        return {items:[biliHome,...db.bookmarks.list()],current:page?.title,saved:page&&db.bookmarks.find(page.url)}
      }
      case 'stickers':return this.stickers!.list()
      case 'sticker-picture':return this.stickers!.picture(arg,this.qq.state()?.sticker)
      case 'sticker-edit':return this.stickers!.change(arg)
      case 'sticker-prepare':return this.stickers!.prepare(arg)
      case 'sticker-cancel':this.stickers!.cancel();return true
      case 'sticker-delete':return this.stickers!.change(arg,true)
      case 'touch':this.phone.touch();return true
      case 'alarms':return this.native.alarms(this.life!.signal)
      case 'window':this.desktop?.command(z.enum(['fold','unfold','scale']).parse(arg.command));this.phone.touch();return true
      case 'music':{
        if(['play','resume','next','prev'].includes(String(arg.op))&&this.phone.state().phase==='rest')this.present('music')
        return this.music!.run(arg,this.life!.signal)
      }
      case 'capture':return this.capture(this.life!.signal,true)
      case 'video':if(arg.command==='pause')this.together.cancel();this.player.control(command.parse(arg.command));return {ok:true}
      case 'pin':this.phone.pin(arg.pin===true);return this.phone.state()
      case 'preview-app':{
        const app=z.string().parse(arg.app)
        if(!this.apps.has(app))throw Error('应用未安装')
        this.phone.open(app,'浏览手机',!!this.player.state())
        this.display(app,{action:'tab'})
        return this.phone.state()
      }
      case 'app-page':return this.apps.page(String(arg.app),this.life!.signal)
      case 'app-action':return this.execute('app',arg)
      case 'notes':return {rev:db.rev,undo:db.canUndo,items:db.list(String(arg.q??''),arg.archived===true,z.number().int().nonnegative().parse(arg.offset??0),50).map(n=>({...n,photo:db.photo(n.id)}))}
      case 'history':return db.history(z.number().int().positive().parse(arg.id))
      case 'preview':this.pendingPlan=db.rev;return {rev:db.rev,items:db.preview()}
      case 'organize':{
        if(arg.op==='archive'&&(this.pendingPlan!==db.rev||arg.confirm!==true))throw Error('请重新预览并确认')
        if(!['archive','undo','delete'].includes(String(arg.op)))throw Error('未知操作')
        const {confirm,...cmd}=arg
        const change=db.mutate(cmd);this.pendingPlan=undefined;this.record('organize')
        this.phone.open('notes','便签已更新',!!this.player.state());return change
      }
      case 'export':return db.export(arg.format==='md'?'md':'json')
      case 'memory-excerpts':return this.native.excerpts(arg,this.life!.signal)
      case 'memory-prepare':return this.native.prepare(arg)
      case 'memory-cancel':this.native.cancel(String(arg.token));return true
      case 'memory-confirm':{const saved=await this.native.confirm(arg,this.life!.signal);this.record('memory');return saved}
      case 'memory':return this.native.memory(arg.path===undefined?undefined:String(arg.path),this.life!.signal)
      case 'picture':return this.reader.picture(String(arg.pageRef))
      case 'read':case 'act':{
        const {blobs,...publicReply}=await this.execute(method,arg)
        return publicReply
      }
      default:throw Error('未开放的面板操作')
    }
  }
  webUi():WorldWebUiDecl{
    const override=join(this.ctx.botDir,'prompts','worlds','pocket','ENV_PROMPT.md')
    return {label:'口袋手机',panels:[{id:'phone',title:'手机详情',getMethods:['state']}],
      config:[{id:'world:pocket:host',owner:'world:pocket',schema:{type:'object',title:'原生联动',properties:{
        'worlds.pocket.consoleUrl':{type:'string',title:'本机控制台地址',description:'auto 自动读取本机端口，留空关闭，重新启用后生效。'},
        'worlds.pocket.galleryDir':{type:'string',title:'只读生图库',description:'相对数据目录的子目录，如 imggen/images。留空不读取，重新启用生效。'},
        'worlds.pocket.hidePrivate':{type:'boolean',title:'录屏隐私保护',default:false,description:'隐藏私聊内容、私聊足迹和浏览听歌标题。重新启用生效。'}
      }}}],
      promptDocs:[{key:'worlds.pocket.envPrompt',title:'使用手机',description:'日常陪伴与查阅规则',path:existsSync(override)?override:prompt,deploymentPath:override,role:'envPrompt',vars:[]}],
      invoke:async(panel,method,args)=>{
        if(panel!=='phone')throw Error('未知面板')
        return this.panel(method,(args[0]??{}) as Args)
      },
      stream:(panel,s)=>{
        if(panel!=='phone')return s.close()
        this.sockets.add(s);s.onClose(()=>this.sockets.delete(s))
        s.send(JSON.stringify({type:'phone',state:this.phone.state()}))
      }}
  }
}
const definition:WorldDefinition<Config>={
  id:'pocket',label:'口袋手机',defaults:()=>({enabled:false,consoleUrl:'auto',hidePrivate:false,galleryDir:''}),
  create:ctx=>new PocketWorld(ctx),describe:{tools:spec,events:[{type:'pocket.cowatch',description:'一起看时的关键帧、附近字幕或结束提醒',trigger:'debounce'}]}
}
export default definition
