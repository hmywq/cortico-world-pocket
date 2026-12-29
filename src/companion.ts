import {z} from 'zod'
import type {Activity} from './footprint.ts'
import type {PocketSession} from './session.ts'

const keys=['valence','calmness','hurt','anger','energy','social_drive'] as const
const snapshot=z.object({
  enabled:z.literal(true),axes_meta:z.array(z.object({key:z.enum(keys),value:z.number().min(0).max(100)})).length(6)
})
export function readAxes(input:unknown){
  const parsed=snapshot.safeParse(input)
  if(!parsed.success)return
  const values=new Map(parsed.data.axes_meta.map(a=>[a.key,Math.round(a.value)]))
  if(values.size===keys.length)return keys.map(key=>values.get(key)!)
}

// No titles, URLs, identities, excerpts or inferred mood deltas cross this boundary.
const categories={
  focus:['digital_focus_companion','专注陪伴'],game:['digital_game_companion','游戏陪伴'],
  music:['digital_listening','听歌'],browser:['digital_open_read','网页阅读'],
  video:['digital_video','观影'],duo:['digital_watch_party','共同观影']
} as const
type Bridge={applyLifeEvent:(type:string,reason:string,deltas:never[],note:string)=>unknown}
const symbol=Symbol.for('cortico.worlds.emotionMemory.v1')
const prefs=z.strictObject({widget:z.boolean().default(true),bubble:z.boolean().default(true),share:z.boolean().default(true)})
const timer=z.strictObject({mode:z.enum(['pomodoro','free']),start:z.int().nonnegative(),spent:z.int().nonnegative(),
  target:z.int().min(0).max(180*60000),paused:z.boolean()})
const command=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('start'),mode:z.literal('pomodoro'),minutes:z.int().min(1).max(180)}),
  z.strictObject({op:z.enum(['free','pause','resume','finish','cancel','state'])}),
  z.strictObject({op:z.literal('settings'),key:z.enum(['widget','bubble','share']),on:z.boolean()})
])
export class Companion {
  private prefs
  private clock?:NodeJS.Timeout
  private focus?:z.output<typeof timer>
  private reading?:Promise<number[]|undefined>
  private cache?:{at:number,axes?:number[]}
  private last=new Map<string,number>()
  private readonly signal:AbortSignal
  constructor(private s:PocketSession){
    this.signal=s.life!.signal
    const shelf=s.store.shelf
    this.prefs=prefs.parse(shelf.read('companion',{}))
    this.focus=timer.safeParse(shelf.read('focus',null)).data
    this.arm()
  }
  get paused(){return !!this.focus?.paused}
  get busy(){return !!this.focus}
  stop(){clearTimeout(this.clock)}
  private axes(){
    if(this.cache&&Date.now()-this.cache.at<30000)return Promise.resolve(this.cache.axes)
    return this.reading??=this.s.native.emotion(this.signal).then(input=>{
      const axes=readAxes(input)
      this.cache={at:Date.now(),axes}
      return axes
    }).finally(()=>{this.reading=undefined})
  }
  async share(kind:Activity){
    if(this.signal.aborted||!this.prefs.share||this.s.ctx.cfg.hidePrivate||!Object.hasOwn(categories,kind))return
    const key=kind==='video'&&this.s.cinema.room.seats().partner?'duo':kind as keyof typeof categories
    const [type,label]=categories[key]
    const bridge=(globalThis as Record<symbol,Bridge|undefined>)[symbol]
    if(!bridge||typeof bridge.applyLifeEvent!=='function')return
    if(Date.now()-(this.last.get(type)??-Infinity)<60000)return
    this.last.set(type,Date.now())
    if(!await this.axes()||this.signal.aborted||!this.prefs.share||bridge!==(globalThis as Record<symbol,unknown>)[symbol])return
    const note='口袋手机 · '+label
    await bridge.applyLifeEvent(type,note,[],note)
  }
  private elapsed(){
    const f=this.focus!
    return f.spent+(f.paused?0:Math.max(0,Date.now()-f.start))
  }
  private arm(){
    this.stop()
    const f=this.focus
    if(!f?.target||f.paused)return
    const ms=f.target-this.elapsed()
    if(ms<=0)this.finish()
    else this.clock=setTimeout(()=>this.arm(),ms).unref()
  }
  private save(value?:z.output<typeof timer>){
    this.s.store.shelf.save('focus',value??null)
    this.focus=value
    this.arm()
    this.s.send({type:'companion'})
  }
  private finish(){
    const f=this.focus!,seconds=Math.floor(Math.min(this.elapsed(),f.target||Infinity)/1000)
    const label=f.target?'番茄钟':'自由专注'
    this.save()
    const summary=label+' · '+(seconds>=60?Math.floor(seconds/60)+' 分钟':seconds+' 秒')
    this.s.record('focus',summary)
    if(seconds>=60)this.s.rhythm?.share('focus',summary)
  }
  async panel(input:unknown){
    const a=command.parse(input),now=Date.now()
    const f=this.focus
    if(a.op==='settings'){
      this.prefs=this.s.store.shelf.save('companion',{...this.prefs,[a.key]:a.on})
      this.s.send({type:'companion'})
    }else if(a.op==='start'||a.op==='free'){
      if(f)throw Error('已有专注计时')
      this.save({mode:a.op==='free'?'free':'pomodoro',start:now,spent:0,paused:false,target:a.op==='start'?a.minutes*60000:0})
    }else if(a.op!=='state'){
      if(!f)throw Error('计时已结束')
      if(a.op==='pause'&&!f.paused)this.save({...f,paused:true,spent:this.elapsed()})
      else if(a.op==='resume'&&f.paused)this.save({...f,paused:false,start:now})
      else if(a.op==='cancel')this.save()
      else if(a.op==='finish')this.finish()
    }
    return this.local()
  }
  local(){
    const {items}=this.s.store.footprint.list({},this.s.ctx.cfg.hidePrivate)
    const last=items.find(i=>i.kind==='focus'||i.kind==='game')
    return {prefs:this.prefs,focus:this.focus,count:items.length,latest:items[0]?.label,
      summary:last?.title,focusSummary:items.find(i=>i.kind==='focus')?.title,game:this.s.arcade?.playing}
  }
  async mood(){
    if(this.prefs.widget){
      const axes=await this.axes()
      if(this.prefs.widget&&axes)return {axes}
    }
    return {}
  }
}
