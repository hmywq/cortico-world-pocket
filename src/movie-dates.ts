import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import type {PocketSession,Args} from './session.ts'
import type {Shelf} from './shelf.ts'
import type {CinemaRoom} from './cinema-room.ts'
import {nickname,playlist} from './cinema-link.ts'
import type {Alarm} from './native.ts'

const meeting=z.strictObject({
  items:playlist,partner:nickname,at:z.int().positive(),
  remind:z.boolean().default(false),alarm:z.string().min(1).max(80).optional()
})
const saved=meeting.extend({id:z.uuid(),setAt:z.int(),warned:z.boolean(),done:z.boolean()})
type Plan=z.output<typeof saved>
const clock=(at:number)=>new Date(at).toLocaleTimeString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'})
const note=(p:Plan)=>'约 '+p.partner+' 一起看 · '+p.items[0].bvid+(p.items.length>1?' 等 '+p.items.length+' 部':'')
const cooldown=180000
export class MovieDates {
  private rows:Plan[]
  private timer?:NodeJS.Timeout
  private confirming?:{id:string,request:string,until:number,text:string,show:string}
  private submitting=false
  constructor(private s:PocketSession,private shelf:Shelf,private room:CinemaRoom){
    this.rows=z.array(saved).catch([]).parse(shelf.read('cinema_dates',[]))
  }
  stop(){clearTimeout(this.timer);this.confirming=undefined}
  private persist(){
    this.shelf.save('cinema_dates',this.rows)
    this.arm()
  }
  arm(){
    clearTimeout(this.timer)
    const next=Math.min(...this.rows.filter(p=>!p.done).map(p=>p.at-(p.remind&&!p.warned?300000:0)))
    if(Number.isFinite(next)&&this.s.life)this.timer=setTimeout(()=>this.tick(),Math.min(2147483647,Math.max(0,next-Date.now()))).unref()
  }
  private notice(message:string){
    this.s.send({type:'cinema-notice',message})
    const current=this.s.phone.state()
    if(current.phase==='rest')this.s.showBadge('clock',true,message)
  }
  private tick(){
    if(!this.s.life)return
    const now=Date.now()
    for(const p of this.rows){
      if(p.done)continue
      if(p.at>now){
        if(!p.warned&&p.remind&&p.at-now<=300000){
          p.warned=true
          if(this.s.apps.has('cinema')&&!this.s.ctx.cfg.hidePrivate)this.notice('还有 5 分钟，和 '+p.partner+' 的约片就要开始了')
        }
        continue
      }
      p.done=true
      if(!this.s.apps.has('cinema')||this.s.ctx.cfg.hidePrivate||now-p.at>300000)continue
      this.s.record('clock')
      this.notice('开播提醒 · '+note(p))
      const phone=this.s.phone.state()
      if(this.room.busy||this.s.mobile||this.s.desktop?.webOpen||this.s.player.state()||this.s.qq.state()||
         phone.pinned||['sleep','hidden','drag'].includes(phone.mode)||this.s.ctx.cfg.hidePrivate||
         phone.held&&!['home','clock','cinema'].includes(phone.app))continue
      void this.room.start('我',p.items).catch(()=>this.notice('已到开播时间，请在约片页手动打开'))
    }
    this.persist()
    this.s.send({type:'cinema-room'})
  }
  alarms(){
    return this.rows.filter(p=>!p.done).map(p=>({id:'cinema-'+p.id,at:p.at,setAt:p.setAt,note:note(p),
      daily:false,verified:true,cinema:true}))
  }
  merge<T extends Alarm>(items:T[]){
    return [...items,...this.alarms()].sort((a,b)=>a.at-b.at)
  }
  async clocks(){
    try{
      const data=await this.s.native.alarms(this.s.life!.signal)
      return {...data,items:this.merge(data.items)}
    }catch(e){
      const items=this.alarms()
      if(!items.length)throw e
      return {timezone:'Asia/Shanghai',items}
    }
  }
  private response(message:string,confirm=false){
    this.s.desktop?.send({type:'edge-cinema',action:{op:'invitation',key:this.s.lastDisplay?.key,badge:message,on:confirm}})
    this.notice(message)
    return {message,confirm}
  }
  clearInvite(){
    if(!this.confirming)return
    this.confirming=undefined
    this.response('已取消邀请')
  }
  async invite(plan?:Plan,confirm=false){
    const s=this.s,now=Date.now(),show=plan?.id??String(s.lastDisplay?.key??'')
    const pending=this.confirming
    this.confirming=undefined
    if(s.ctx.cfg.hidePrivate||s.inbox.privacy)return this.response('隐私保护已开启，邀请已关闭')
    const left=this.shelf.read('cinema_invited',0)+cooldown-now
    if(left>0||this.submitting)return this.response('邀请冷却中 · '+Math.ceil(Math.max(1,left)/1000)+' 秒')
    const text=plan?'主人，'+clock(plan.at)+' 来小电视一起看电影吧！':'主人，小影院开播啦，来一起看吧！'
    if(!s.apps.builtin('qq'))return this.response('仅本机 · '+text)
    if(!confirm){
      const qq=await s.inbox.panel({})
      if(s.inbox.privacy||s.ctx.cfg.hidePrivate)return this.response('隐私保护已开启，邀请已关闭')
      if(qq.local||!qq.connected)return this.response('仅本机 · '+text)
      const target=qq.threads.find(t=>t.id===qq.id)
      if(!target||target.id!==s.inbox.inviteTarget||!qq.writable||target.kind!=='好友')return this.response('请先在 QQ 选中主人的好友会话')
      this.confirming={id:target.id,request:randomUUID(),until:now+30000,text,show}
      return this.response('发给 '+target.name.slice(0,12)+'（尾号 '+target.number.slice(-4)+'） · '+text,true)
    }
    if(!pending||pending.id!==s.inbox.inviteTarget||pending.show!==show||pending.until<=now)return this.response('请重新核对邀请对象')
    this.submitting=true
    try{
      await s.inbox.panel({op:'send',id:pending.id,text:pending.text,requestId:pending.request})
      if(!s.life)return
      this.shelf.save('cinema_invited',Date.now())
      return this.response('已交给桌宠 · 请在 QQ 核对结果')
    }catch{return this.response('未确认提交，请核对好友会话和隐私设置')}
    finally{this.submitting=false}
  }
  async panel(a:Args){
    if(a.action==='list'){
      const alarms=await this.s.native.alarms(this.s.life!.signal).catch(()=>undefined)
      return {plans:this.rows,alarms:alarms?.items.filter(i=>i.verified&&i.at>Date.now()).map(({id,at})=>({id,at}))??[]}
    }
    if(a.action==='add'){
      const input=meeting.parse(a.input)
      if(input.alarm){
        const data=await this.s.native.alarms(this.s.life!.signal)
        if(!data.items.some(i=>i.id===input.alarm&&i.verified&&i.at===input.at))throw Error('原生闹钟已变化')
      }
      const now=Date.now()
      if(input.at<=now||input.at>now+31*86400000||this.rows.some(p=>!p.done&&Math.abs(p.at-input.at)<60000))throw Error('请选择未来 31 天内不重复的时间')
      if(this.rows.filter(p=>!p.done).length>=20)throw Error('约片已满')
      const row={...input,remind:input.remind&&input.at-now>300000,id:randomUUID(),setAt:now,done:false,warned:false}
      this.rows=[...this.rows.filter(p=>!p.done),row,...this.rows.filter(p=>p.done).slice(-5)].sort((a,b)=>a.at-b.at)
      this.persist();this.s.record('clock')
      return row
    }
    const row=this.rows.find(p=>p.id===a.id)
    if(!row)throw Error('约片已变化')
    if(a.action==='cancel'){
      if(this.confirming?.show===row.id)this.clearInvite()
      this.rows=this.rows.filter(p=>p!==row);this.persist();return true
    }
    if(a.action==='host')return this.room.panel({action:'host',name:nickname.parse(a.name),items:row.items})
    if(a.action==='start')return this.room.start('我',row.items)
    if(a.action==='invite')return this.invite(row,a.confirm===true)
    throw Error('未知的约片动作')
  }
}
