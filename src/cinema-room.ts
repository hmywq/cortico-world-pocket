import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {CinemaLink,nickname,playlist,type Packet} from './cinema-link.ts'
import type {Args,PocketSession} from './session.ts'
import type {Media} from './edge.ts'
import type {CinemaState} from './cinema.ts'

type List=z.output<typeof playlist>
type Frame=Extract<Packet,{type:'state'}>
export type Screening={
  cinemaSession:{id:string,host:string,partner:string,connected:boolean},
  coWatchSync:{sequence:number,at:number,paused:boolean,version:number}
}
const actions=z.enum(['pause','resume','prev','next','seek','solo'])
const request=z.object({name:nickname,items:playlist.optional(),code:z.string().max(48).optional()})

export class CinemaRoom {
  private link=new CinemaLink(()=>this.ready(),p=>this.receive(p),()=>this.offline())
  private name=''
  private list:List=[]
  private latest?:Frame
  private loading=false
  private pending?:{until:number,at:number,paused:boolean}
  private sent=0
  // Progress ticks can cross a guest button press. A new clip or explicit edit supersedes it.
  private barrier=0
  private aligning=0
  private received=0
  private epoch=0
  private opening=false
  private waiting=false
  constructor(private s:PocketSession,private current:()=>CinemaState|undefined,
    private play:(clip:List[number],show:Screening)=>Promise<CinemaState>){}
  get busy(){return this.waiting||this.link.connected||this.loading}
  seats(){
    if(!this.link.connected)return {}
    return {nick:this.name,partner:this.link.partner,seat:this.link.isHost?undefined:this.link.id}
  }
  badge(){
    const f=this.latest
    if(!f)return ''
    const who=this.link.connected?'同步中   '+this.name+'  ×  '+this.link.partner:'○ 单人放映   '+this.name
    return who+'     第 '+(f.sequence+1)+' 集   ·   '+(f.paused?'暂停一下吧':'一起看这一幕')
  }
  private notify(message:string){
    this.s.send({type:'cinema-notice',message})
    this.s.send({type:'cinema-room'})
  }
  private ready(){
    this.waiting=false
    if(this.link.isHost){
      const initial=this.frame(0,this.link.id)
      this.link.send(initial)
      void this.open(initial).catch(()=>this.offline())
    }
    this.notify('已和 '+this.link.partner+' 配对')
  }
  private frame(sequence:number,session:string):Frame{
    return {type:'state',session,...this.list[sequence],sequence,seconds:0,paused:false,version:(this.latest?.version??0)+1}
  }
  private async open(frame:Frame){
    const epoch=++this.epoch
    this.loading=true;this.pending=undefined;this.latest=frame;this.aligning=0;this.barrier=frame.version
    const {session:id,version,sequence,seconds:at,paused}=frame
    const {partner,connected,isHost}=this.link
    try{
      await this.play({bvid:frame.bvid,page:frame.page},{
        cinemaSession:{id,host:connected&&!isHost?partner:this.name,partner,connected},
        coWatchSync:{sequence,at,paused,version}
      })
    }finally{
      if(epoch===this.epoch){
        this.loading=false
        if(this.link.connected&&!this.link.isHost&&this.latest){
          if(this.latest.sequence!==sequence||this.latest.bvid!==frame.bvid||this.latest.page!==frame.page){
            const next=this.latest
            void this.open(next).catch(()=>this.offline())
          }else this.align()
        }
      }
    }
  }
  private apply(op:string,seconds=0){
    const now=this.current()
    if(!now?.cinemaSession)return
    const action={key:now.key,op,seconds,badge:this.badge()}
    this.s.desktop?.send({type:'edge-cinema',action})
    this.s.send({type:'cinema-sync',...action})
  }
  private reflect(){
    const now=this.current(),f=this.latest
    if(!now?.coWatchSync||!f)return
    now.coWatchSync={sequence:f.sequence,at:f.seconds,paused:f.paused,version:f.version}
  }
  private receive(p:Packet){
    if(p.type==='request'){
      if(!this.latest||p.version<this.barrier||p.version>this.latest.version||this.loading)return
      void this.command(p.op,p.seconds).catch(()=>this.offline())
      return
    }
    const prev=this.latest
    if(prev&&prev.version>=p.version)return
    this.latest=p;this.received=Date.now()
    if(this.loading)return
    if(!prev||prev.sequence!==p.sequence||prev.bvid!==p.bvid||prev.page!==p.page){
      void this.open(p).catch(()=>this.offline())
    }else{
      this.reflect()
      if(prev.paused!==p.paused)this.aligning=0
      this.align()
    }
  }
  private align(){
    const f=this.latest,m=this.s.mobile,now=Date.now()
    if(!f||!m||m.bvid!==f.bvid||m.page!==f.page||this.loading||now<this.aligning)return
    const target=f.seconds+(f.paused?0:Math.min(1.4,(now-this.received)/1000))
    if(m.paused!==f.paused||Math.abs(m.seconds-target)>1.25){
      this.apply(f.paused?'hold':'align',target)
      this.aligning=now+850
    }
  }
  private broadcast(seconds:number,paused:boolean,explicit=false){
    const f=this.latest!
    this.latest={...f,seconds,paused,version:f.version+1}
    if(explicit||paused!==f.paused)this.barrier=this.latest.version
    this.sent=Date.now();this.reflect()
    this.link.send(this.latest)
  }
  sample(m:Media){
    const f=this.latest
    if(!f||this.loading||f.bvid!==m.bvid||f.page!==m.page)return
    if(this.link.connected&&!this.link.isHost){this.align();return}
    if(m.ended&&f.sequence+1<this.list.length){
      void this.command('next').catch(()=>this.offline());return
    }
    const pending=this.pending
    if(pending&&Date.now()<pending.until&&(m.paused!==pending.paused||Math.abs(m.seconds-pending.at)>2))return
    this.pending=undefined
    if(m.paused!==f.paused||Math.abs(m.seconds-f.seconds)>1.25||!m.paused&&Date.now()-this.sent>=1150){
      this.broadcast(m.seconds,m.paused)
      if(f.paused!==m.paused)this.apply('status')
    }
  }
  async command(input:unknown,time?:unknown){
    const op=actions.parse(input),f=this.latest
    if(op==='solo'){this.offline();return true}
    if(!f||this.loading)return false
    const seconds=op==='seek'?z.number().min(0).max(604800).parse(time):undefined
    if(this.link.connected&&!this.link.isHost){
      this.link.send({type:'request',session:f.session,version:f.version,op,seconds})
    }else if(op==='prev'||op==='next'){
      const i=(f.sequence+(op==='next'?1:-1)+this.list.length)%this.list.length
      const next=this.frame(i,f.session)
      this.link.send(next);await this.open(next)
    }else{
      const at=seconds??this.s.mobile?.seconds??f.seconds,paused=op==='seek'?f.paused:op==='pause'
      this.pending={at,paused,until:Date.now()+3500}
      this.broadcast(at,paused,true)
      this.apply(paused?'hold':'align',at)
    }
    return true
  }
  start(name:string,items:List){
    if(this.busy)throw Error('正在合屏，请先退出')
    this.name=nickname.parse(name);this.list=playlist.parse(items)
    return this.open(this.frame(0,randomUUID()))
  }
  private offline(){
    const now=this.current()
    if(now?.cinemaSession){
      this.apply('solo')
      delete now.cinemaSession;delete now.coWatchSync
    }
    this.leave()
    this.notify('已退出合屏，保留当前播放')
  }
  leave(){
    this.epoch++;this.waiting=false;this.loading=false;this.pending=undefined;this.latest=undefined
    this.link.close();this.list=[]
  }
  async panel(a:Args){
    const op=z.enum(['info','host','join','stage','cancel','single','control']).parse(a.action)
    if(op==='control')return this.command(a.command,a.seconds)
    if(op==='cancel'){this.offline();return true}
    if(op==='info')return {waiting:this.waiting,partner:this.link.partner,stage:await this.s.native.stage(this.s.life!.signal)}
    if(this.opening||this.busy||this.current())throw Error('请先退出本次放映或配对')
    const {name,items,code}=request.parse(a)
    if(op==='single')return this.start(name,playlist.parse(items))
    this.opening=true
    const epoch=this.epoch
    try{
      const stage=op==='stage'?await this.s.native.stage(this.s.life!.signal):undefined
      if(!this.s.life||epoch!==this.epoch||op==='stage'&&!stage)throw Error('请核对舞台连接')
      this.name=name
      if(op==='host'||stage?.role==='host'){
        this.list=playlist.parse(items)
        this.waiting=true
        const join=await this.link.listen(name,stage?.stagePort)
        return {waiting:true,code:join}
      }
      await this.link.join(name,code??'',stage?.stagePort)
      return {connected:true}
    }catch(e){if(this.epoch===epoch)this.leave();throw e}
    finally{this.opening=false}
  }
}
