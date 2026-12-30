import type {Shelf,WebApp} from './shelf.ts'
import {z} from 'zod'

// All app identifiers live here, never in the model's tool schema.
const installed=[
  {id:'clock',name:'闹钟',icon:'alarm-clock',actions:{alarms:'offset?；设置与取消用原生闹钟'}},
  {id:'notes',name:'便签',icon:'notebook-pen',actions:{organizer:'do:preview / history id offset?',notes:'q?/id?/offset?/archived?',save:'text rev requestId(重试不变) id? category? tags? pinned?'}},
  {id:'browser',name:'浏览器',icon:'globe-2',actions:{
    go:'url=bili/douyin/网址',snapshot:'可见编号',type:'id q submit?',tap:'id',swipe:'direction? up/down',wide:'on',back:'',leave:'',
    bili:'q page?',search:'q sources?',page:'url 或 pageRef + linkId/cursor/page，mode? auto/text/visual',
    info:'bvid',comments:'bvid rpid? sort?',subtitles:'bvid cid?/p?',play:'bvid page?',watch:'看当前帧',cowatch:'只允许关闭 on=false',
    bookmark:'do:save 当前页 title? / remove id? / list offset? / open id'
  }},
  {id:'memory',name:'记忆',icon:'library',actions:{journal:'核对原生记忆目录状态，读写用原生工具'}},
  {id:'stickers',name:'表情',icon:'smile',actions:{sticker_info:'查看数量与情绪分类',pick:'emotion? q? 按情绪或短别名挑图，复制标记给 QQ'}},
  {id:'album',name:'相册',icon:'images',actions:{photos:'do:list offset? / wallpaper id / caption id text requestId?',capture:'抓拍当前视频帧'}},
  {id:'music',name:'听歌',icon:'music-2',actions:{song:'do:search q source?=auto|netease|bili|local / play 或 favorite bvid / create name / add 或 remove list bvid / list list? / playlist list? from?=favorites|playlist|local / mode mode=order|loop|one|shuffle / pause resume prev next stop。按心情挑歌'}},
  {id:'footprint',name:'足迹',icon:'footprints',actions:{footprint:'do:today / recent 近七日，仅活动摘要'}},
  {id:'cinema',name:'小电视',icon:'tv-minimal-play',actions:{cinema:'do: reels q? 或 source=local / next / prev / list offset? / search q / play id 或 bvid / shape mode=portrait|landscape|theater / note text / frame / history / books / dates / pause / resume / stop / douyin / quiet / invite'}},
  {id:'qq',name:'QQ',icon:'message-circle',actions:{messages:'do:unread / refresh / focus 定位未读'}},
  {id:'study',name:'口袋书房',icon:'book-open',actions:{study:'do:state / start minutes=25 / free / pause / resume / finish'}},
  {id:'arcade',name:'口袋游乐厅',icon:'gamepad-2',actions:{arcade:'do:games 列游戏 / solo game=gomoku|four|three|pairs|自研编号 / versus game=gomoku|four 与主人下 / state / move cell 从0数格或列 version? / resign / again / leave'}},
  {id:'store',name:'应用商店',icon:'shopping-bag',actions:{apps:'offset? 已安装',library:'offset? 浏览商店与安装状态'}},
  {id:'about',name:'设置',icon:'smartphone',actions:{appearance:'do:state / theme mode=light|dark / style blur? shade? opacity? glass? / label id name / interests / rhythm / quiet / shape mode',rename:'name',set_wallpaper:'wall=xingli/sushifish/mist/aurora/sunset/dust'}}
] as const
const key=z.string().regex(/^[a-z][a-z0-9_-]{0,23}$/)
const label=z.string().trim().min(1).max(16)
const app=z.strictObject({
  id:key,name:label,icon:z.enum(['message-circle','image','gamepad-2','compass','smile','sparkles','smartphone']),
  actions:z.array(z.strictObject({op:key,label,input:label.optional()})).max(6)
})
const screen=z.strictObject({title:label,text:z.string().max(500)})
export type PhoneApp=z.input<typeof app>&{
  render:(signal:AbortSignal)=>Promise<z.input<typeof screen>>|z.input<typeof screen>
  run:(op:string,args:{q?:string},signal:AbortSignal)=>void|Promise<void>
}
export const slots={browser:'edge',watch:'co-watch',messages:'qq',stickers:'stickers',gallery:'gallery',duo:'duo-game',study:'study',studio:'wall-studio',experience:'experience'} as const
const reserved=new Set(['home','video','state','open','close','__proto__','constructor','prototype'])
const blocked=(id:string)=>reserved.has(id)||Object.hasOwn(Object.prototype,id)
const base=new Map<string,typeof installed[number]>(installed.map(a=>[a.id,a]))
const owners=new Map(installed.flatMap(a=>Object.keys(a.actions).map(op=>[op,a.id] as const)))
export class PhoneApps {
  private shelf?:Shelf
  private disabled=new Set<string>()
  private links:WebApp[]=[]
  private readonly extra=new Map<string,PhoneApp>()
  private readonly hooks=new Map<string,string>()
  constructor(private notify:(id?:string,action?:string)=>void){this.reset()}
  reset(){
    this.extra.clear();this.hooks.clear();this.disabled.clear()
    this.shelf=undefined;this.links=[]
    for(const tool of ['alarm_set','alarm_cancel','alarm_list','qq_reminder'])this.link(tool,'clock')
    for(const tool of ['write_file','edit_file','append_file','read_file','list_files','glob_files','grep_files','move_file','delete_file'])
      this.link(tool,'memory')
  }
  attach(shelf:Shelf,upgrade:boolean){
    this.shelf=shelf
    this.links=shelf.custom()
    this.disabled=new Set(shelf.read<string[]>('disabled',upgrade?[]:['memory']))
    shelf.save('disabled',[...this.disabled])
  }
  private known(id:string){return base.has(id)||this.extra.has(id)||this.links.some(a=>a.id===id)}
  web(id:string){return this.has(id)?this.links.find(a=>a.id===id):undefined}
  catalog(){
    const all=[...installed.filter(a=>!this.extra.has(a.id)),...this.extra.values(),...this.links]
    return all.map(({id,name,icon})=>({id,name,icon,installed:this.has(id),system:id==='store'||id==='about',
      web:this.links.some(a=>a.id===id),plugin:this.extra.has(id)}))
  }
  list(){
    return this.catalog().filter(a=>a.installed).map(({id,name,icon,web,plugin})=>({
      id,name,icon,...web?{web}:{},...plugin?{plugin}:{}
    }))
  }
  menu(){
    const core:string[]=[]
    const extra:string[]=[]
    for(const {id,name} of this.list())(base.has(id)?core:extra).push(id+' '+name)
    return {core,extra}
  }
  has(id:string):boolean{return id==='home'||this.known(id)&&!this.disabled.has(id)}
  install(id:string,on:boolean){
    if(!this.shelf||!this.known(id)||['store','about'].includes(id))throw Error('无法更改系统项或未知应用')
    if(on)this.disabled.delete(id);else this.disabled.add(id)
    this.shelf.save('disabled',[...this.disabled])
    this.notify()
  }
  add(input:unknown){
    if(!this.shelf)throw Error('手机未启动')
    const entry=this.shelf.add(input)
    this.links.push(entry)
    this.notify()
    return entry.id
  }
  // Store protocol. New listings need an explicit install, legacy register() remains compatible.
  offer(input:PhoneApp){return this.register(input,true)}
  owner(op:string){return owners.get(op)}
  mapped(tool:string){const id=this.hooks.get(tool);return id&&this.has(id)?id:undefined}
  link(tool:string,id:string){
    if(!/^[\w.:-]{1,100}$/.test(tool)||tool==='pocket_use'||!this.has(id)||this.hooks.has(tool))throw Error('请检查工具名和应用')
    this.hooks.set(tool,id)
    return ()=>{if(this.hooks.get(tool)===id)this.hooks.delete(tool)}
  }
  present(id:string,action='open'){
    if(!this.has(id))return false
    queueMicrotask(()=>{if(this.has(id))this.notify(id,action)})
    return true
  }
  register(input:PhoneApp,listing=false){
    const {run,render,...meta}=input
    const desc=app.parse(meta)
    const {id,actions}=desc
    if(blocked(id)||id.startsWith('web_')||this.extra.has(id)||this.known(id)&&id!=='qq'&&id!==slots.study||typeof run!=='function'||typeof render!=='function'||
      actions.some(a=>blocked(a.op))||new Set(actions.map(a=>a.op)).size!==actions.length)throw Error('重复或非法应用声明')
    if(listing){
      if(!this.shelf)throw Error('手机未启动')
      const seen=this.shelf.read<string[]>('offers',[])
      if(id!=='qq'&&id!==slots.study&&!seen.includes(id)){
        this.disabled.add(id)
        this.shelf.save('disabled',[...this.disabled])
        this.shelf.save('offers',[...seen,id])
      }
    }
    const entry={...desc,run,render}
    this.extra.set(id,entry)
    this.notify()
    return ()=>{
      if(this.extra.get(id)!==entry)return
      this.extra.delete(id)
      for(const [tool,target] of this.hooks)if(target===id)this.hooks.delete(tool)
      this.notify()
    }
  }
  builtin(id:string){return this.has(id)&&!this.extra.has(id)?base.get(id):undefined}
  async page(id:string,signal:AbortSignal,op?:string,args:unknown={}){
    const extension=this.extra.get(id)
    if(!this.has(id)||!extension)throw Error('应用未安装')
    signal.throwIfAborted()
    if(op){
      const action=extension.actions.find(a=>a.op===op)
      if(!action)throw Error('应用未开放此操作')
      const parsed=(action.input?z.strictObject({q:z.string().trim().min(1).max(180)}):z.strictObject({})).safeParse(args)
      if(!parsed.success)throw Error(action.input?'请提供 q':'此操作无需参数')
      await extension.run(op,parsed.data,signal)
    }
    signal.throwIfAborted()
    const page=screen.parse(await extension.render(signal))
    signal.throwIfAborted()
    if(!this.has(id)||this.extra.get(id)!==extension)throw Error('应用已卸载')
    return {...page,actions:extension.actions}
  }
}
