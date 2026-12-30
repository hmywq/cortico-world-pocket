import type {WorldDefinition} from 'cortico/world.ts'
import type {OutputTap,RunPhase,ToolDef,ToolSpec,World,WorldHost,WorldStreamSocket,WorldWebUiDecl} from 'cortico/core/types.ts'
import {existsSync,mkdirSync,readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {z} from 'zod'
import {liveActivity} from './feedback.ts'
import {Companion} from './companion.ts'
import {Arcade} from './arcade.ts'
import {Cinema} from './cinema.ts'
import {Desktop} from './desktop.ts'
import {viewer,type Inspect} from './vision.ts'
import {MusicPlayer,ShellPlayer,type Player} from './player.ts'
import {qqTool} from './qq.ts'
import {QqPhone} from './qq-phone.ts'
import {Rhythm} from './rhythm.ts'
import {ecology} from './footprint.ts'
import {Music} from './music.ts'
import {Album} from './album.ts'
import {Notes} from './notes.ts'
import {Stickers} from './stickers.ts'
import {Reader} from './reader.ts'
import {PocketSession,type Config,type Context,type Args,type Payload} from './session.ts'
import {execute,type Api} from './commands.ts'
import {invokePanel} from './panel.ts'
import {correction,normalizeRequest} from './guide.ts'
export type {PocketGame,GameView} from './games.ts'
export {slots,type PhoneApp} from './apps.ts'

const folder=dirname(fileURLToPath(import.meta.url))
const prompt=join(folder,existsSync(join(folder,'../ENV_PROMPT.md'))?'..':'../..','ENV_PROMPT.md')
const pocketGuide=readFileSync(prompt,'utf8').trim()
const spec:ToolSpec[]=[{name:'pocket_use',tags:['act','write','read'],description:'手机。open 可带 app，state 查看，close 收起。按屏上提示调用，参数放 args。',
  parameters:{type:'object',additionalProperties:false,required:['op'],properties:{
    op:{type:'string'},app:{type:'string'},args:{type:'object',additionalProperties:true}}}}]
const request=z.strictObject({op:z.string().min(1),app:z.string().min(1).optional(),args:z.record(z.string(),z.unknown()).optional()})

export class PocketWorld implements World {
  readonly id='pocket'
  get games(){return this.session.games}
  readonly apps
  readonly phone
  private readonly session:PocketSession
  private desktop?:Desktop
  private running:string[]=[]
  private readonly cues=new Map<string,number>()
  private sockets=new Set<WorldStreamSocket>()
  private listeners=new Set<(event:Payload)=>void>()
  private seq=0

  constructor(ctx:Context,reader=new Reader(),createPlayer:(root:string,closed:()=>void)=>Player=
    ()=>new ShellPlayer(()=>this.desktop,()=>this.session.life!.signal),inspect?:Inspect){
    this.session=new PocketSession(ctx,reader,createPlayer,inspect,()=>this.desktop,event=>this.send(event))
    this.apps=this.session.apps
    this.phone=this.session.phone
  }

  async start(_host:WorldHost){
    const session=this.session
    if(session.life)return
    session.host=_host
    session.inspect??=viewer(session.ctx.botDir,_host)
    const path=join(session.ctx.dataDir,'pocket')
    mkdirSync(path,{recursive:true})
    const dbFile=join(path,'notes.sqlite')
    const upgrade=existsSync(dbFile)
    const {preset}=session.ctx.cfg
    session.db=new Notes(dbFile,preset==='sushifish'||preset==='xingli'?preset:undefined)
    session.syncDevice()
    session.apps.attach(session.db.shelf,upgrade)
    session.cinema=new Cinema(path,session.db.shelf,session)
    const mediaPort=await session.cinema.start()
    if(_host.modelFacts&&process.platform==='win32'){
      this.desktop=new Desktop(session.ctx.botDir,session.ctx.dataDir,(method,arg)=>this.panel(method,arg),
        ()=>{
          session.clearBadge();session.qq.clear();this.phone.close();session.watchJob?.abort()
          void session.player.close().catch(()=>session.host?.log.warn('播放窗未及时退出'))
        },
        position=>this.send({type:'window-state',folded:position.folded}),
        ()=>this.phone.touch(),session.onMedia,session.toggle,session.bookmarksChanged,
        title=>{if(!/^B 站 · BV/.test(title))session.record('browser',title)},
        message=>{this.send({type:'window-error',message});_host.log?.warn(message)},
        mediaPort,async folder=>{if(session.apps.has('cinema'))await session.cinema.mount(folder)},()=>session.endVideo(),()=>session.cinema.swap(),focusGuard=>{
          if(!session.life)return
          session.music?.setQuiet(focusGuard.quiet)
          if(focusGuard.quiet)session.together.cancel()
          this.send({type:'focusGuard',focusGuard})
        })
      this.desktop.configureFocus(session.db.shelf.read<boolean>('focusGuard',true)!==false)
    }
    session.album=new Album(session.ctx.dataDir,session.ctx.cfg.galleryDir)
    session.music=new Music(new MusicPlayer(session.ctx.dataDir,()=>session.music?.ended(),id=>session.cinema.audioUrl(id),()=>this.desktop?.focusGuard),session.reader,session.db,data=>{
      if(!session.life)return
      if((data as Args).status==='playing')this.phone.touch()
      this.send({type:'music',data})
    },(name,track)=>{
      session.record('music',name)
      session.rhythm?.interests.music(track)
    },session.cinema.audio,(track,added)=>{
      session.rhythm?.interests.music(track,3)
      if(added)session.rhythm?.share('collect',track.title)
    })
    session.stickers=new Stickers(session.ctx.dataDir,session.ctx.botDir,session.db)
    session.life=new AbortController()
    session.inbox=new QqPhone(session)
    session.arcade=new Arcade(session)
    session.companion=new Companion(session)
    session.restoreWatch()
    session.rhythm=new Rhythm(session)
    session.companion.arm()
    session.cinema.dates.arm()
    await session.checkPet(session.life)
  }
  async stop(){
    const session=this.session
    session.life?.abort(); session.life=undefined; this.seq++
    this.lastActivity=''
    this.cues.clear();session.clearBadge();session.qq.stop()
    session.arcade?.stop();session.companion?.stop()
    session.inbox?.stop();session.rhythm?.stop();session.rhythm=undefined
    session.together.set(false);session.reader.clear()
    session.reading?.abort();session.reading=undefined;this.running=[];session.pendingPlan=undefined
    this.phone.reset();this.phone.pin(false);this.phone.pose('idle')
    for(const s of this.sockets)s.close('已停止')
    this.sockets.clear();this.listeners.clear()
    this.apps.reset()
    session.native.cancel()
    const stickers=session.stickers;session.stickers=undefined
    await stickers?.close()
    const music=session.music;session.music=undefined
    session.cinema?.close()
    session.db?.close();session.db=undefined
    await Promise.all([session.player.close(),this.desktop?.close(),music?.close()])
    this.desktop=undefined;session.host=undefined
  }

  private stagesQq(name:string){
    return this.apps.has('qq')&&qqTool(name)&&(name==='qq_reminder'||!this.apps.mapped(name))
  }
  private ambient(name:string,raw:string,complete:boolean){
    if(this.apps.mapped(name)||name!=='starpost_use'&&!name.startsWith('feast_'))return
    const session=this.session
    const life=session.life
    const kind=ecology(name,raw,session.ctx.cfg.hidePrivate)
    if(complete)this.cues.set(name,(this.cues.get(name)??0)+1)
    else if(this.cues.get(name)){
      this.cues.set(name,this.cues.get(name)!-1)
      return
    }
    if(!kind)return
    queueMicrotask(()=>{
      if(!life||life.signal.aborted)return
      session.record(kind)
      session.showBadge(kind,name==='starpost_use')
    })
  }
  outputTap():OutputTap{
    const session=this.session
    return {externalizes:()=>false,onAbort:()=>session.qq.clear(),onEvent:e=>{
      if(!session.life)return
      // Core ends the model round before dispatching non-eager tools.
      if(e.type==='response.created'){session.qq.clearPending();this.cues.clear()}
      if(e.type==='response.output_item.added'&&e.item?.type==='function_call'&&this.stagesQq(e.item.name))
        return session.qq.begin(e.item.name,e.item.id,e.item.arguments??'',session.maskPrivate)
      if(e.type==='response.function_call_arguments.delta')return session.qq.delta(e.item_id,e.delta)
      if(e.type!=='response.output_item.done'||e.item?.type!=='function_call')return
      if(e.item.status==='completed')this.ambient(e.item.name,e.item.arguments,true)
      if(this.stagesQq(e.item.name)){
        if(e.item.status!=='completed')return session.qq.clearPending()
        if(e.item.name==='qq_send'){
          const inbox=session.inbox,raw=e.item.arguments
          queueMicrotask(()=>inbox.outgoing(raw))
        }
        return session.qq.capture(e.item.name,e.item.arguments,session.maskPrivate,e.item.id)
      }
      if(!['pet_say','pet_act'].includes(e.item.name))return
      try{
        const a=JSON.parse(e.item.arguments)
        const actions=e.item.name==='pet_act'?[a.actions].flat():String(a.script??'').match(/[【<＜][^】>＞\n]{1,32}[】>＞]/g)?.flatMap(x=>x.slice(1,-1).split(/[,，\s]+/))
        for(const word of actions??[]){
          if(['pocketoff','放手机'].includes(word)){session.qq.clear();this.phone.close()}
          if(['pocket','掏手机'].includes(word)&&this.phone.state().phase==='rest')this.phone.open('home','打开手机')
        }
      }catch{}
    }}
  }

  // Extensions can follow activity without receiving chat bodies, URLs or media.
  onActivity(listener:(event:{app:string,action:string,sequence:number})=>void){
    return this.subscribe(e=>{
      if(e.type==='display'&&typeof e.app==='string'&&this.apps.has(e.app))
        listener({app:e.app,action:String(e.action??'open'),sequence:Number(e.sequence)})
    })
  }
  subscribe(listener:(event:Payload)=>void){ this.listeners.add(listener);return ()=>this.listeners.delete(listener) }
  private lastActivity=''
  private send(event:Payload){
    if(event.type==='theme'||event.type==='name')this.session.syncDevice()
    if(this.session?.life&&['arcade','companion','phone','music','cowatch','footprint','display','progress'].includes(String(event.type))){
      const label=liveActivity(this.session)
      if(label!==this.lastActivity){
        this.lastActivity=label;this.send({type:'activity',label})
      }
    }
    this.desktop?.send(event)
    for(const listener of this.listeners){try{listener(event)}catch{this.listeners.delete(listener)}}
    for(const s of this.sockets){try{if(s.open)s.send(JSON.stringify(event))}catch{this.sockets.delete(s)}}
  }

  onRunPhase(phase:RunPhase){
    const session=this.session
    if(!session.life)return
    session.rhythm?.phase(phase.state!=='idle')
    if(['idle','delivering','backoff','handoff'].includes(phase.state))session.qq.clearPending()
    const previous=this.running.slice()
    this.running=[...phase.running]
    // A figure can briefly move without ending an active app or stopping its player.
    if(!session.standalone&&this.running.includes('pet_move_to')&&!this.phone.state().held)this.phone.pose('walk')
    else if(previous.includes('pet_move_to'))this.phone.pose('idle')
    for(const name of this.running){
      const i=previous.indexOf(name)
      if(i>=0){previous.splice(i,1);continue}
      if(name==='pet_move_to')continue
      if(name.startsWith('alarm_'))this.seq++
      const app=this.apps.mapped(name)
      this.ambient(name,'',false)
      if(['alarm_set','alarm_cancel'].includes(name))session.record('clock')
      if(app==='memory'&&/^(?:write|edit|append|move|delete)_file$/.test(name))session.record('memory')
      if(this.stagesQq(name)){
        const life=session.life
        if(['qq_send','qq_poke','qq_forward_by_id'].includes(name)){
          setImmediate(()=>{if(!life.signal.aborted)session.record('qq')})
        }
        session.qq.start(name,app==='clock'?'clock':'qq')
        continue
      }
      if(app==='memory'||app==='clock')session.present(app,name)
      else if(app)this.apps.present(app,name)
    }
    for(const name of previous)if(qqTool(name))session.qq.finish(name)
    if(previous.some(n=>this.apps.mapped(n)==='memory')&&!this.running.some(n=>this.apps.mapped(n)==='memory')&&this.phone.state().app==='memory'){
      this.phone.open('memory','同步原生记忆目录',!!session.player.state())
      session.display('memory',{action:'refresh'})
    }
    if(previous.some(n=>n.startsWith('alarm_'))&&!this.running.some(n=>n.startsWith('alarm_'))){
      const life=session.life, seq=++this.seq
      queueMicrotask(async()=>{
        if(life.signal.aborted||this.phone.state().app!=='clock')return
        try{
          const {items}=await session.native.alarms(life.signal)
          if(seq!==this.seq||life.signal.aborted||this.phone.state().app!=='clock')return
          const count=items.filter(a=>a.verified).length
          this.phone.open('clock','已核对 '+count+' 项',!!session.player.state())
          this.send({type:'alarms',items:session.cinema.dates.merge(items)})
        }catch{if(seq===this.seq&&!life.signal.aborted&&this.phone.state().app==='clock')this.phone.open('clock','未核实保存结果')}
      })
    }
  }

  private get override(){return join(this.session.ctx.botDir,'prompts','worlds','pocket','ENV_PROMPT.md')}
  envPromptVars():Record<string,string>{
    // Deployment prompts replace the whole template. The optional include is immutable package text.
    return existsSync(this.override)?{pocketGuide}:{}
  }
  tools():ToolDef[]{
    return [{...spec[0],interruptible:true,handler:async(input,ctx)=>{
      const raw=(input&&typeof input==='object'?input:{}) as Args
      const parsed=request.safeParse(typeof raw.app==='string'&&this.apps.has(raw.app)&&!this.apps.builtin(raw.app)?input:normalizeRequest(input))
      const invalid=()=>({text:JSON.stringify({ok:false,error:'动作与参数不匹配，请照 example 调用',...correction(this.session,raw.op??raw.do,raw.app)}),failed:true as const})
      if(!parsed.success)return invalid()
      const {op,app,args={}}=parsed.data
      if(Object.hasOwn(args,'kind')||Object.hasOwn(args,'op')||Object.hasOwn(args,'app'))return invalid()
      const owner=op==='launch'&&app&&this.apps.web(app)?app:op==='capture'&&['browser','cinema'].includes(app??'')?app:this.apps.owner(op)
      if((app&&!this.apps.has(app))||(!app&&owner&&!this.apps.has(owner)))return invalid()
      if((op==='cowatch'&&args.on!==false)||(op==='capture'&&!this.apps.has('album')))return invalid()
      const extension=app&&!this.apps.web(app)&&this.apps.has(app)&&app!=='home'&&!this.apps.builtin(app)
      if(op!=='open'&&op!=='state'&&op!=='close'&&!extension&&(!owner||app&&app!==owner))return invalid()
      if(op==='open'&&Object.keys(args).length||['state','close'].includes(op)&&(app||Object.keys(args).length))return invalid()
      let reply
      if(op==='open')reply=await this.execute('act',{op,app:app??'home'},ctx.signal)
      else if(extension)reply=await this.execute('app',{op,app,args},ctx.signal)
      else if(['play','close','save','rename'].includes(op))reply=await this.execute('act',{op,...args},ctx.signal)
      else reply=await this.execute('read',{kind:op,...args},ctx.signal)
      const {text,failed,blobs}=reply
      return {text,...(blobs?{blobs}:{}),...(failed?{failed:true as const}:{})}
    }}]
  }

  execute(api:Api,args:Args,parent?:AbortSignal){
    return execute(this.session,api,args,parent)
  }
  panel(method:string,arg:Args={}):Promise<unknown>{
    return invokePanel(this.session,method,arg,(api,args)=>this.execute(api,args))
  }
  webUi():WorldWebUiDecl{
    const override=this.override
    return {label:'口袋手机',panels:[{id:'phone',title:'手机详情',getMethods:['state']}],
      config:[{id:'world:pocket:host',owner:'world:pocket',schema:{type:'object',title:'原生联动',properties:{
        'worlds.pocket.localConsole':{type:'boolean',title:'连接本机原生控制台',default:true,description:'仅供闹钟、记忆与联动使用。关闭后不连接本机控制台，重新启用生效。'},
        'worlds.pocket.consoleUrl':{type:'string',title:'本机控制台地址',description:'auto 自动读取本机端口，留空关闭，重新启用后生效。'},
        'worlds.pocket.preset':{type:'string',title:'桌宠预设',enum:['xingli','sushifish'],default:'xingli',description:'xingli 星璃 · sushifish 苏轼鱼。重新启用后生效，已保存的外观可在「桌面与本机」重置。'},
        'worlds.pocket.galleryDir':{type:'string',title:'只读生图库',description:'相对数据目录，如 imggen。读取本层和一层普通子目录，留空关闭，重新启用生效。'},
        'worlds.pocket.showPrivatePreview':{type:'boolean',title:'允许 QQ 私聊预览',default:false,description:'默认隐藏私聊正文、联系人和图片。开启后仅演出经过脱敏的预览。'},
        'worlds.pocket.hidePrivate':{type:'boolean',title:'录屏隐私保护',default:false,description:'优先隐藏私聊预览、私聊足迹和浏览听歌标题，并关闭网页抓拍。重新启用生效。'}
      }}}],
      promptDocs:[{key:'worlds.pocket.envPrompt',title:'使用手机',description:'日常陪伴与查阅规则',path:existsSync(override)?override:prompt,deploymentPath:override,role:'envPrompt',
        vars:existsSync(override)?[{name:'pocketGuide',description:'当前版本通用手机用法，建议角色覆盖放在第一行。',multiline:true}]:[]}],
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
  id:'pocket',label:'口袋手机',defaults:()=>({enabled:false,consoleUrl:'auto',localConsole:true,hidePrivate:false,showPrivatePreview:false,galleryDir:'',preset:'xingli'}),
  create:ctx=>new PocketWorld(ctx),describe:{tools:spec,events:[
    {type:'pocket.share',description:'经主人开启的轻分享，遵守冷却与勿扰',trigger:'debounce'},
    {type:'pocket.cowatch',description:'一起看时的关键帧、附近字幕或结束提醒',trigger:'debounce'},
    {type:'pocket.qq-request',description:'用户在 QQ 会话中确认的单条发送请求',trigger:'flush'}]}
}
export default definition
