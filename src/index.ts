import type {WorldDefinition} from 'cortico/world.ts'
import type {RunPhase,ToolDef,ToolSpec,World,WorldHost,WorldStreamSocket,WorldWebUiDecl} from 'cortico/core/types.ts'
import {existsSync,mkdirSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {z} from 'zod'
import {viewer,type Inspect} from './vision.ts'
import {Gesture} from './gesture.ts'
import {VideoWindow,play,command,type Player} from './player.ts'
import {Notes} from './notes.ts'
import {Native} from './native.ts'
import {Reader,receipt} from './reader.ts'
import {createPhone} from '../integrations/figure-shared/pocket-prop.js'
import {estimateTokens} from './surf/snapshots.ts'

const folder=dirname(fileURLToPath(import.meta.url))
const prompt=join(folder,existsSync(join(folder,'../ENV_PROMPT.md'))?'..':'../..','ENV_PROMPT.md')
const str={type:'string'},int={type:'integer'}
const types=['state','notes','alarms','page','search','bili','info','subtitles','comments','watch']
const spec:ToolSpec[]=[
  {name:'pocket_read',tags:['read'],description:'查看手机、便签、闹钟或查阅公开文字。watch 按需看本机当前播放帧、画面文字和附近字幕，不需要参数。q 为搜索词，url 为网页地址，bvid 和 cid 指定视频和分P。',
   parameters:{type:'object',additionalProperties:false,required:['kind'],properties:{kind:{type:'string',enum:types},id:int,q:str,url:str,bvid:str,cid:int,page:int,offset:int,archived:{type:'boolean'}}}},
  {name:'pocket_act',tags:['write','act'],description:'掏出或收起手机，新增或修改便签。play 用 bvid 和可选的 page 在主人桌面打开 B 站视频，close 关闭。save 需 text、rev 与重试不变的 requestId，修改需 id。',
   parameters:{type:'object',additionalProperties:false,required:['op'],properties:{op:{type:'string',enum:['open','close','save','play']},bvid:str,page:int,id:int,text:str,rev:int,requestId:str,category:str,tags:{type:'array',items:str},pinned:{type:'boolean'}}}}
]
interface Config {enabled:boolean,consoleUrl:string}
type Context={cfg:Config,dataDir:string,botDir:string}
type Args=Record<string,unknown>
type Payload=Record<string,unknown>
const simple=z.strictObject({kind:z.enum(['state','notes','alarms']),id:z.number().int().positive().optional(),
  q:z.string().max(120).optional(),archived:z.boolean().optional(),offset:z.number().int().nonnegative().optional()})
const uiOnly=z.strictObject({op:z.enum(['open','close'])})
const toolApps:Record<string,string>={
  alarm_set:'clock',alarm_cancel:'clock',alarm_list:'clock',
  write_file:'notes',edit_file:'notes',append_file:'notes',
  surfing_read_page:'browser',surfing_search_all:'browser',surfing_read_bili:'browser',surfing_search_bili:'browser'
}
export class PocketWorld implements World {
  readonly id='pocket'
  private gesture:Gesture
  private player:Player
  private inspect?:Inspect
  private watchJob?:AbortController
  private title=''
  readonly phone=createPhone((state:{phase:string,app:string,owned:boolean})=>{
    this.gesture.sync(state.app,state.phase!=='rest'&&state.phase!=='putting',state.owned)
    if(state.phase==='rest'||state.phase==='putting')this.reading?.abort()
    this.send({type:'phone',state})
  })
  private db?:Notes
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
    this.native=new Native(ctx.cfg.consoleUrl,ctx.botDir)
    this.gesture=new Gesture(ctx.dataDir)
    this.player=createPlayer(ctx.dataDir,()=>{
      this.watchJob?.abort()
      this.title=''
      if(this.phone.state().app==='video')this.phone.close()
      this.send({type:'video',open:false})
    })
  }
  async start(_host:WorldHost){
    this.inspect??=viewer(this.ctx.botDir,_host)
    if(this.life)return
    const path=join(this.ctx.dataDir,'pocket')
    mkdirSync(path,{recursive:true})
    this.db=new Notes(join(path,'notes.sqlite'))
    this.life=new AbortController()
  }
  async stop(){
    this.life?.abort(); this.life=undefined; this.seq++
    this.reading?.abort();this.reading=undefined;this.running=[];this.pendingPlan=undefined
    this.phone.reset();this.phone.pin(false);this.phone.pose('idle')
    for(const s of this.sockets)s.close('已停止')
    this.sockets.clear();this.listeners.clear()
    this.db?.close();this.db=undefined
    await this.player.close()
  }
  subscribe(listener:(event:Payload)=>void){ this.listeners.add(listener);return ()=>this.listeners.delete(listener) }
  private send(event:Payload){
    for(const listener of this.listeners){try{listener(event)}catch{this.listeners.delete(listener)}}
    for(const s of this.sockets){try{if(s.open)s.send(JSON.stringify(event))}catch{this.sockets.delete(s)}}
  }
  private get store(){if(!this.db)throw Error('手机未启动');return this.db}
  onRunPhase(phase:RunPhase){
    if(!this.life)return
    const previous=this.running.slice()
    this.running=[...phase.running]
    if(this.running.includes('pet_move_to'))this.phone.pose('walk')
    else if(previous.includes('pet_move_to'))this.phone.pose('idle')
    for(const name of this.running){
      const i=previous.indexOf(name)
      if(i>=0){previous.splice(i,1);continue}
      if(name==='pet_move_to')continue
      if(name.startsWith('alarm_'))this.seq++
      if(Object.hasOwn(toolApps,name))this.phone.open(toolApps[name],name.startsWith('alarm')?'正在核对闹钟':name.startsWith('surfing')?'阅读公开资料':'正在记录')
    }
    if(previous.some(n=>n.startsWith('alarm_'))&&!this.running.some(n=>n.startsWith('alarm_'))){
      const life=this.life, seq=++this.seq
      queueMicrotask(async()=>{
        if(life.signal.aborted||this.phone.state().app!=='clock')return
        try{
          const {items}=await this.native.alarms(life.signal)
          if(seq!==this.seq||life.signal.aborted||this.phone.state().app!=='clock')return
          const count=items.filter(a=>a.verified).length
          this.phone.open('clock','已核对 '+count+' 项')
          this.send({type:'alarms',items})
        }catch{if(seq===this.seq&&!life.signal.aborted&&this.phone.state().app==='clock')this.phone.open('clock','未核实保存结果')}
      })
    }
  }
  envPromptVars(){return {}}
  tools():ToolDef[]{
    return spec.map((decl,i)=>({...decl,interruptible:!i,handler:async(args,ctx)=>{
      const {text,failed}=await this.execute(i?'act':'read',args,ctx.signal)
      return {text,...(failed?{failed:true as const}:{})}
    }}))
  }
  private progress(){
    const current=this.player.state()
    if(!current)return null
    const {bvid,page,media}=current
    const m=media&&'seconds' in media?media:null
    return {bvid,page,title:this.title||m?.title||bvid,currentTime:m?.seconds,duration:m?.duration,paused:m?.paused}
  }
  private async watch(parent:AbortSignal){
    if(this.watchJob)throw Error('正在看本次画面')
    const current=this.progress()
    if(!current||current.currentTime==null)throw Error('还没有可读的播放画面')
    const job=this.watchJob=new AbortController()
    const signal=AbortSignal.any([job.signal,parent,AbortSignal.timeout(34000)])
    try{
      const shot=await this.player.frame(signal)
      try{
        const near=this.reader.nearby(current.bvid,current.page,shot.seconds,AbortSignal.any([signal,AbortSignal.timeout(4200)])).catch(()=>'')
        const seen=await this.inspect!(shot,signal)
        const captions=await near
        signal.throwIfAborted()
        return {ok:true,...current,currentTime:shot.seconds,frameBytes:shot.jpeg.length,source:shot.source,...seen,captions:captions||'此处未取得独立字幕'}
      }finally{shot.jpeg.fill(0)}
    }catch{
      throw Error(signal.aborted?'本次看画面已取消或超时':'未能核实当前画面，请稍后再看，勿凭简介猜测')
    }finally{this.watchJob=undefined}
  }
  async execute(api:'act'|'read',args:Args,parent?:AbortSignal) {
    let cap=200
    let result:Payload
    let failed=false
    const life=this.life
    try{
      if(!life)throw Error('手机未启动')
      const db=this.store
      const signal=parent?AbortSignal.any([life.signal,parent]):life.signal
      signal.throwIfAborted()
      if(api==='act'){
        if(args.op==='play'){
          const p=play.safeParse(args)
          if(!p.success)throw Error('请提供 BV 号和有效分 P')
          this.reading?.abort()
          await this.player.open(p.data.bvid,p.data.page)
          const current=this.player.state()
          if(current)void this.reader.read({kind:'info',bvid:p.data.bvid},AbortSignal.any([life.signal,AbortSignal.timeout(4800)])).then(info=>{
            if(this.player.state()===current)this.title=info.title
          }).catch(()=>{})
          if(signal.aborted){await this.player.close();signal.throwIfAborted()}
          this.phone.open('video','一起看 B 站 · P'+p.data.page,true)
          this.send({type:'video',open:true})
          result={ok:true,window:'opened',bvid:p.data.bvid,page:p.data.page}
        }else if(args.op==='save'){
          const saved=db.mutate(args)
          result={ok:true,...saved}
          this.phone.open('notes','已保存便签')
        }else{
          const parsed=uiOnly.safeParse(args)
          if(!parsed.success)throw Error('只允许打开、播放、收起或保存')
          if(parsed.data.op==='open'){
            if(this.player.state())this.phone.open('video','一起看 B 站',true)
            else this.phone.open('home','看看手机')
          }
          else {this.reading?.abort();this.phone.close();await this.player.close()}
          result={ok:true,rev:db.rev,phase:this.phone.state().phase}
        }
      }else if(args.kind==='watch'){
        if(Object.keys(args).length!==1)throw Error('watch 仅查看本机当前播放窗')
        cap=800
        result=await this.watch(signal)
      }else if(['state','notes','alarms'].includes(String(args.kind))){
        const parsed=simple.safeParse(args)
        if(!parsed.success)throw Error('不支持的读取参数')
        const a=parsed.data
        if(a.kind==='state')result={ok:true,rev:db.rev,phase:this.phone.state().phase,app:this.phone.state().app,video:this.progress()}
        else if(a.kind==='notes'){
          this.phone.open('notes','翻阅便签')
          if(a.id){
            const n=db.get(a.id)
            result={ok:true,rev:db.rev,id:n.id,text:n.text.slice(a.offset??0)}
          }else result={ok:true,rev:db.rev,items:db.list(a.q,a.archived,a.offset,5).map(n=>({id:n.id,text:n.text.slice(0,35),pinned:n.pinned}))}
        }else{
          this.phone.open('clock','核对原生闹钟')
          const {items,timezone}=await this.native.alarms(signal)
          result={ok:true,timezone,items:items.slice(a.offset??0).map(a=>({...a,note:a.note.slice(0,30)}))}
        }
      }else {
        if(['drag','hidden','sleep'].includes(this.phone.state().mode))throw Error('请在桌宠停稳后阅读')
        this.reading?.abort()
        const request=this.reading=new AbortController()
        const combined=AbortSignal.any([signal,request.signal])
        if(!this.player.state())this.phone.open('browser','正在查阅文字',true)
        try{
          const page=await this.reader.read(args,combined)
          combined.throwIfAborted()
          cap=800
          result={ok:true,...page}
        }finally{
          if(this.reading===request){
            this.reading=undefined
            if(this.phone.state().app==='browser'){
              if(combined.aborted)this.phone.close()
              else this.phone.open('browser','纯文字阅读')
            }
          }
        }
      }
    }catch(error){
      failed=true
      const message=error instanceof Error?error.message:'操作未完成'
      result={ok:false,error:(/ENOENT|EACCES|fetch failed|ECONNREFUSED|SQLITE|[A-Z]:\\/i.test(message)?'资料暂不可用，请核对连接和权限':message).slice(0,120)}
    }
    // UI owns the full result. The model gets a bounded and separately projected view.
    let view=result
    if(cap===800&&args.kind!=='watch'&&!failed){
      const {links,items,text,...page}=result
      const rows=items as unknown[]
      const start=rows.length?Number(page.offset):0
      view={...page,text,items:rows.slice(start),links}
    }
    const text=receipt(view,cap)
    const reply={text,failed,bytes:Buffer.byteLength(text),tokens:estimateTokens(text)}
    if(life===this.life && life){
      this.send({type:'receipt',...reply})
      if(!failed&&cap===800&&args.kind!=='watch')this.send({type:'display',app:'browser',page:result})
      if(!failed&&(args.op==='save'||args.kind==='notes'))this.send({type:'display',app:'notes'})
    }
    return {...reply,data:result}
  }
  async panel(method:string,arg:Args={}):Promise<unknown>{
    const db=this.store
    switch(method){
      case 'state':return {rev:db.rev,phone:this.phone.state(),undo:db.canUndo,video:this.player.state(),progress:this.progress()}
      case 'video':this.player.control(command.parse(arg.command));return {ok:true}
      case 'pin':this.phone.pin(arg.pin===true);return this.phone.state()
      case 'preview-app':{
        const app=z.enum(['home','notes','browser','clock','memory']).parse(arg.app)
        if(!this.player.state())this.phone.open(app)
        return this.phone.state()
      }
      case 'notes':return {rev:db.rev,undo:db.canUndo,items:db.list(String(arg.q??''),arg.archived===true,z.number().int().nonnegative().parse(arg.offset??0),50)}
      case 'history':return db.history(z.number().int().positive().parse(arg.id))
      case 'preview':this.pendingPlan=db.rev;return {rev:db.rev,items:db.preview()}
      case 'organize':{
        if(arg.op==='archive'&&(this.pendingPlan!==db.rev||arg.confirm!==true))throw Error('请重新预览并确认')
        if(!['archive','undo','delete'].includes(String(arg.op)))throw Error('未知操作')
        const {confirm,...cmd}=arg
        const change=db.mutate(cmd);this.pendingPlan=undefined
        this.phone.open('notes','便签已更新');return change
      }
      case 'export':return db.export(arg.format==='md'?'md':'json')
      case 'memory':return this.native.memory(arg.path===undefined?undefined:String(arg.path),this.life!.signal)
      case 'read':case 'act':return this.execute(method,arg)
      default:throw Error('未开放的面板操作')
    }
  }
  webUi():WorldWebUiDecl{
    const override=join(this.ctx.botDir,'prompts','worlds','pocket','ENV_PROMPT.md')
    return {label:'口袋手机',panels:[{id:'phone',title:'手机详情',getMethods:['state']}],
      config:[{id:'world:pocket:host',owner:'world:pocket',schema:{type:'object',title:'原生只读联动',properties:{
        'worlds.pocket.consoleUrl':{type:'string',title:'本机控制台地址',description:'例如 http://127.0.0.1:17888，留空关闭，重新启用后生效。'}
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
  id:'pocket',label:'口袋手机',defaults:()=>({enabled:false,consoleUrl:''}),
  create:ctx=>new PocketWorld(ctx),describe:{tools:spec,events:[]}
}
export default definition
