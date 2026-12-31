import type {WorldHost} from 'cortico/core/types.ts'
import {GameRegistry} from './games.ts'
import type {Arcade} from './arcade.ts'
import type {Companion} from './companion.ts'
import type {Cinema} from './cinema.ts'
import {Cowatch,type Progress,type WatchMode} from './cowatch.ts'
import {decodeShot,type Media} from './edge.ts'
import {deployment,type Desktop} from './desktop.ts'
import type {Inspect} from './vision.ts'
import {WorldActivity} from './world-activity.ts'
import {Gesture} from './gesture.ts'
import type {Player} from './player.ts'
import {PhoneApps} from './apps.ts'
import {QqStage} from './qq.ts'
import type {QqPhone} from './qq-phone.ts'
import type {Rhythm} from './rhythm.ts'
import type {Music} from './music.ts'
import type {Activity} from './footprint.ts'
import type {Album,Preset} from './album.ts'
import type {Notes} from './notes.ts'
import {bookmarkPage,videoUrl,type Page} from './bookmarks.ts'
import type {Stickers} from './stickers.ts'
import {Native} from './native.ts'
import type {Reader} from './reader.ts'
import {apps as scenes,createPhone} from '../integrations/figure-shared/pocket-prop.js'

export interface Config {enabled:boolean,consoleUrl:string,localConsole?:boolean,hidePrivate?:boolean,showPrivatePreview?:boolean,galleryDir?:string,preset?:Preset}
export type Context={cfg:Config,dataDir:string,botDir:string}
export type Args=Record<string,unknown>
export type Payload=Record<string,unknown>

// One live phone per World. Asynchronous actions must see the current desktop and lifetime.
export class PocketSession {
  host?:WorldHost
  life?:AbortController
  db?:Notes
  album!:Album
  cinema!:Cinema
  companion!:Companion
  arcade!:Arcade
  readonly games=new GameRegistry((name,result)=>this.record('game',name+' · 单机 · '+result),()=>{
    if(this.life)this.send({type:'arcade'})
  })
  music?:Music
  stickers?:Stickers
  inbox!:QqPhone
  rhythm?:Rhythm
  private waitingLink=false
  readonly away=new WorldActivity(()=>{
    if(this.waitingLink&&this.away.busy)this.phone.close()
    this.send({type:'world-activity'})
  })
  readonly native:Native
  inspect?:Inspect
  readonly player:Player
  private readonly gesture:Gesture
  standalone=false
  private nextCheck=0
  private modeTimer?:NodeJS.Timeout
  private touchTimer?:NodeJS.Timeout
  pendingPlan?:number
  reading?:AbortController
  browsing?:AbortController
  article?:Page
  lastDisplay?:Payload
  private sequence=0
  badge?:{kind:Activity,label:string,until:number,star:boolean,detail?:string}
  private badgeTimer?:NodeJS.Timeout
  mobile?:Media
  title=''
  private seenVideo=''
  frameCount=0
  private capturing=false
  watchJob?:AbortController

  constructor(readonly ctx:Context,readonly reader:Reader,createPlayer:(root:string,closed:()=>void)=>Player,
    inspect:Inspect|undefined,private getDesktop:()=>Desktop|undefined,readonly send:(event:Payload)=>void){
    this.inspect=inspect
    const configured=ctx.cfg.localConsole===false?'':ctx.cfg.consoleUrl??'auto'
    const port=deployment(ctx.botDir).port
    this.native=new Native(configured==='auto'?(port?'http://127.0.0.1:'+port:''):configured,ctx.botDir)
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
  endVideo(){
    this.cinema?.end()
    if(this.player.state()&&this.phone.state().app==='video'){
      void this.player.close()
      this.send({type:'video',open:false})
      this.present(this.apps.has('browser')?'browser':'home')
    }
  }
  get desktop(){return this.getDesktop()}
  get maskPrivate(){return this.inbox?.privacy||this.ctx.cfg.hidePrivate===true||this.ctx.cfg.showPrivatePreview!==true}
  preview(show:ReturnType<QqStage['state']>|null):ReturnType<QqStage['state']>|null{
    if(!show||!this.inbox?.privacy)return show
    const {at,until,app,done,draft,kind}=show
    return {at,until,app,done,draft,kind,text:'内容已隐藏'}
  }
  get store(){if(!this.db)throw Error('手机未启动');return this.db}

  readonly apps=new PhoneApps((app,action)=>{
    if(!this.life)return
    if(!app){
      this.send({type:'apps',apps:this.apps.list()})
      if(!this.apps.has(this.phone.state().app)&&this.phone.state().app!=='video')this.present('home','open')
    }else this.follow(app,action)
  })
  follow(app:string,action?:string){
    if(this.ctx.cfg.hidePrivate||this.qq.state()||!this.rhythm?.allowPopup())return
    this.phone.open(app)
    this.waitingLink=this.phone.state().phase==='waiting'
    this.display(app,{action})
  }
  present(app:string,action='open'){
    this.phone.open(app,'',!!this.player.state())
    this.display(app,{action})
  }
  display(app:string,details:Payload={}){
    if(['rest','putting'].includes(this.phone.state().phase))return
    this.lastDisplay={type:'display',app,sequence:++this.sequence,...details}
    this.send(this.lastDisplay)
  }
  record(kind:Activity,title=''){
    try{
      if(this.db?.footprint.add(kind,title,this.ctx.cfg.hidePrivate)&&kind!=='qq'){
        this.send({type:'footprint'})
        void this.companion?.share(kind).catch(()=>{})
      }
    }catch{/* Optional local history must never interrupt another tool. */}
  }

  clearBadge(){
    clearTimeout(this.badgeTimer)
    if(!this.badge)return
    this.badge=undefined
    this.send({type:'badge'})
  }
  showReminder(detail:string){
    // The appointment remains available in the calendar. A reminder owns no window or gesture.
    if(this.away.busy||this.rhythm?.noInvites||this.companion.busy||this.qq.state()||this.phone.state().phase!=='rest')return
    this.badge={kind:'clock',label:'小电视 · 约片提醒',until:Date.now()+12500,star:true,detail}
    this.send({type:'badge',badge:this.badge})
    clearTimeout(this.badgeTimer)
    this.badgeTimer=setTimeout(()=>this.clearBadge(),12500).unref()
  }
  private qqVisible=false
  readonly qq=new QqStage(show=>{
    if(show){
      if(!this.rhythm?.allowPopup(this.qqVisible)){this.qq.clear();return}
      if(!this.qqVisible){
        this.qqVisible=true
        if(!this.ctx.cfg.hidePrivate)this.desktop?.open()
      }
    }else{
      if(!this.qqVisible)return
      this.qqVisible=false
      if(!this.ctx.cfg.hidePrivate){
        this.rhythm?.dismiss()
        if(this.phone.state().phase==='rest')void this.desktop?.close()
      }
    }
    this.syncGesture()
    this.send({type:'qq',show:this.preview(show)})
  },signal=>this.native.qqRoster(signal),()=>this.host)

  get currentPage(){
    if(this.desktop?.webOpen)return this.desktop.page
    const video=this.player.state()
    if(video)return bookmarkPage(videoUrl(video.bvid,video.page),this.title||video.bvid)
    return this.article
  }
  readonly bookmarksChanged=()=>{
    if(!this.db)return
    const page=this.desktop?.page
    if(page)this.desktop?.send({type:'edge-star',saved:!!this.db.bookmarks.find(page.url)})
    this.send({type:'bookmarks'})
  }
  readonly together=new Cowatch(()=>this.host,signal=>this.frame(signal,true),
    (bv,p,s,signal)=>this.reader.nearby(bv,p,s,signal),(enabled,mode)=>{
      this.desktop?.send({type:'edge-mode',enabled,mode})
      this.player.mode?.(enabled)
      this.send({type:'cowatch',enabled,mode})
    },(bv,p,s,signal)=>this.reader.danmaku(bv,p,s,signal))
  private prefer:WatchMode='solo'
  restoreWatch(){this.prefer=this.store.shelf.read('quiet_playback',false)?'quiet':'solo'}
  beginWatching(allowed=true,keep?:WatchMode){
    const mode=allowed&&!this.ctx.cfg.hidePrivate&&!this.rhythm?.muted?(keep??this.prefer):'quiet'
    this.together.set(mode)
  }
  mode(enabled:boolean|WatchMode){
    const mode=typeof enabled==='boolean'?enabled?'together':'quiet':enabled
    if(mode!=='quiet'&&(!this.progress()||this.ctx.cfg.hidePrivate))throw Error('请先打开视频并关闭录屏保护')
    if(mode==='quiet')this.watchJob?.abort()
    this.together.set(mode)
    this.prefer=mode==='quiet'?'quiet':'solo'
    this.store.shelf.save('quiet_playback',this.prefer==='quiet')
  }
  readonly toggle=(enabled:boolean|WatchMode)=>{
    try{this.mode(enabled)}catch{this.together.set(false)}
  }
  private sample=()=>{
    const media=this.progress()
    if(media&&!media.paused&&!media.ended&&media.currentTime&&media.frames){
      const key=media.bvid+':'+media.page+':'+(media.bvid?'':media.title)
      if(key!==this.seenVideo){
        this.seenVideo=key
        const known=this.music?.page()
        const title=known?.results.find(t=>t.bvid===media.bvid)?.title??known?.favorites.find(t=>t.bvid===media.bvid)?.title
        const activeTitle=this.player.state()?.bvid===media.bvid?this.title:''
        const name=this.cinema?.title||activeTitle||title||(/External Player|嵌入式外链播放器/.test(media.title)?'B 站视频':media.title)
        this.record('video',name)
        if(media.bvid){
          const fav=this.rhythm?.interests.preferred('video')
          if(this.cinema?.reel&&fav&&name.includes(fav))this.rhythm?.share('video',name)
          this.rhythm?.interests.video(name)
        }
      }
    }
    if(!this.desktop?.focusGuard?.quiet&&!this.watchJob&&!this.capturing)this.together.pulse(this.progress())
  }
  clearMedia(keepWatching=false){
    this.watchJob?.abort()
    if(keepWatching)this.together.resetMedia()
    else this.together.set(false)
    if(!this.mobile)return
    this.seenVideo='';this.mobile=undefined
    this.send({type:'progress'})
  }
  readonly onMedia=(media?:Media,key?:string)=>{
    if(key&&!this.cinema?.matches(key,media))return
    if(!media){
      if(this.mobile)this.clearMedia()
      return
    }
    const changed=media.paused!==this.mobile?.paused||media.ended!==this.mobile?.ended
    this.mobile=media
    if(changed)this.send({type:'progress'})
    if(!key&&media.bvid&&media.frames&&!this.seenVideo&&!this.together.state().enabled)this.beginWatching()
    this.cinema?.sample(media);this.sample()
  }
  progress():Progress|null{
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
  private async frame(signal:AbortSignal,auto=false){
    if(this.cinema?.inline)return this.cinema.frame(signal,auto)
    if(!this.mobile||!this.desktop)return this.player.frame(signal,auto)
    return decodeShot(await this.desktop.edge({kind:'frame',on:auto},signal))
  }
  async capture(signal:AbortSignal,manual=false){
    if(!manual&&(this.ctx.cfg.hidePrivate||this.prefer==='quiet'||this.rhythm?.muted))throw Error('已安静挂播，自动抓拍已停用')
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
        this.cinema?.associate(photo.id,frame.seconds)
        this.record(page?'collect':'album')
        this.send({type:'captured'})
        return {ok:true,album:true,at:photo.at}
      }finally{frame.jpeg.fill(0)}
    }finally{this.capturing=false}
  }
  async watch(parent:AbortSignal){
    if(this.ctx.cfg.hidePrivate||this.progress()&&this.together.state().mode==='quiet'&&(this.prefer==='quiet'||this.rhythm?.muted))throw Error('已安静挂播，请主人先切换观看模式')
    if(this.watchJob||this.capturing)throw Error('正在看本次画面')
    const current=this.progress()
    if(!current||current.currentTime==null)throw Error('还没有可读的播放画面')
    this.together.cancel()
    const job=this.watchJob=new AbortController()
    const signal=AbortSignal.any([job.signal,parent,AbortSignal.timeout(34000)])
    try{
      if(this.phone.state().app!=='cinema')this.display('browser',{action:'watch',label:'正在看这一帧'})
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

  readonly phone=createPhone((state:{phase:string,app:string,owned:boolean,mode:string})=>{
    const linked=this.waitingLink
    this.waitingLink=false // A subsequent explicit open replaces the implicit request.
    if(linked&&state.phase==='drawing'&&(this.away.busy||this.rhythm?.noInvites||this.companion.busy)){
      this.phone.reset()
      return
    }
    const active=state.phase!=='rest'&&state.phase!=='putting'
    this.rhythm?.phone(active)
    this.syncGesture()
    if(!active||state.app!=='cinema')this.cinema?.end()
    if(active&&state.app!=='video'&&this.player.state()&&this.desktop?.webOpen){
      void this.player.close()
      this.send({type:'video',open:false})
    }
    if(!active||!['browser','video','cinema'].includes(state.app)&&!this.apps.web(state.app)){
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
      if(!this.qq.state())void this.desktop?.close()
    }else if(state.phase==='drawing'||state.phase==='using'){
      this.desktop?.open()
      this.trackMovement()
    }
    this.send({type:'phone',state})
  })
  syncDevice(){
    if(!this.db)return
    const {style,mode}=this.db.badgeStyle
    this.gesture.configure(this.ctx.cfg.hidePrivate?'口袋手机':this.db.name,style,mode)
  }
  private syncGesture(){
    const {phase,app}=this.phone.state()
    const overlay=this.ctx.cfg.hidePrivate?'':this.qq.state()?.app??''
    const visible=phase==='rest'?overlay:phase==='putting'?'':app
    const target=this.life&&!this.standalone?visible:''
    this.gesture.sync(target&&!Object.hasOwn(scenes,target)?'home':target,!!target)
    if(!visible||!this.life){
      clearInterval(this.modeTimer);this.modeTimer=undefined
    }else if(!this.modeTimer&&this.ctx.cfg.consoleUrl){
      const refresh=()=>{if(this.life&&Date.now()>=this.nextCheck)void this.checkPet(this.life)}
      refresh()
      this.modeTimer=setInterval(refresh,15000).unref()
    }
  }
  async checkPet(life:AbortController){
    this.nextCheck=Date.now()+14000
    const standalone=!await this.native.petActive(life.signal,rows=>this.away.directory(rows))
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
}
