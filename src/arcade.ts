import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {advance,robot,start,type Board,type Seat,type Action,type Game} from './board.ts'
import {PairLink} from './cinema-link.ts'
import type {PocketSession} from './session.ts'

const game=z.enum(['gomoku','four']),version=z.int().positive()
const action=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('move'),cell:z.int().min(0).max(120)}),
  z.strictObject({op:z.literal('resign')}),z.strictObject({op:z.literal('again')})
])
const session=z.uuid()
const packet=z.union([
  z.strictObject({type:z.literal('state'),session,begin:game}),
  z.strictObject({type:z.literal('state'),session,version,seat:z.union([z.literal(1),z.literal(2)]),action}),
  z.strictObject({type:z.literal('request'),session,version,action})
])
type Message=z.output<typeof packet>
const input=z.discriminatedUnion('op',[
  z.strictObject({op:z.enum(['state','leave'])}),
  z.strictObject({op:z.enum(['host','stage','solo']),game}),
  z.strictObject({op:z.literal('join'),code:z.string().trim().max(48)}),
  z.strictObject({op:z.literal('act'),session,version,action})
])
export class Arcade {
  private link=new PairLink('arcade',packet,()=>this.ready(),p=>this.receive(p),()=>this.offline())
  private board?:Board
  private seat:Seat=1
  private mode:'idle'|'solo'|'waiting'|'online'|'lost'='idle'
  private code?:string
  private id=''
  private pending?:Action
  private choice?:Game
  private timer?:NodeJS.Timeout
  private epoch=0
  private busy=false
  constructor(private s:PocketSession){}
  get playing(){return this.mode==='waiting'||(this.mode==='online'||this.mode==='solo')&&this.board?.result===undefined}
  private state(){
    return {mode:this.mode,seat:this.seat,session:this.id,board:this.board,code:this.code,choice:this.choice}
  }
  private notify(){
    this.s.send({type:'arcade'})
  }
  stop(){
    this.epoch++;this.link.close();clearTimeout(this.timer)
    this.mode='idle';this.pending=undefined;this.code=undefined;this.board=undefined;this.id='';this.choice=undefined;this.seat=1
  }
  private offline(){
    this.mode='lost';this.code=undefined
    this.link.close()
    this.notify()
  }
  private ready(){
    this.code=undefined
    this.id=this.link.id
    this.seat=this.link.isHost?1:2
    if(this.link.isHost){
      this.mode='online';this.board=start(this.choice!)
      this.link.send({type:'state',session:this.id,begin:this.choice!})
      this.notify()
    }
  }
  private receive(p:Message){
    if('begin' in p){
      if(this.mode!=='waiting'||this.board)throw Error('重复开局')
      this.mode='online';this.choice=p.begin;this.board=start(p.begin)
      this.notify()
      return
    }
    const b=this.board
    if(!b||this.mode!=='online')throw Error('尚未入局')
    if(p.type==='request'){
      if(p.version===b.version)this.commit(2,p.action)
    }else{
      const acknowledged=p.seat===1||JSON.stringify(p.action)===JSON.stringify(this.pending)
      this.pending=undefined
      if(!acknowledged||p.version!==b.version||!this.commit(p.seat,p.action))throw Error('双方进度不同')
    }
  }
  private commit(seat:Seat,action:Action){
    const b=this.board!,solo=this.mode==='solo'
    const next=advance(b,seat,action,solo)
    if(!next)return false
    if(this.link.isHost)this.link.send({type:'state',session:this.id,seat,action,version:b.version})
    this.board=next
    if(next.result!==undefined&&b.result===undefined){
      const result=next.result===0?'平':next.result===this.seat?'胜':'负'
      this.s.record('game',(next.game==='four'?'四子棋':'五子棋')+' · '+(solo?'单机':'联机')+' · '+result)
    }
    this.notify()
    if(solo&&next.turn===2&&next.result===undefined){
      this.timer=setTimeout(()=>{
        if(this.board===next&&this.mode==='solo')this.commit(2,{op:'move',cell:robot(next)})
      },360).unref()
    }
    return true
  }
  async panel(raw:unknown){
    const a=input.parse(raw)
    if(a.op==='state')return this.state()
    if(a.op==='leave'){this.stop();this.notify();return this.state()}
    if(a.op==='act'){
      const b=this.board
      if(!b||!['solo','online'].includes(this.mode)||a.session!==this.id||b.version!==a.version||
        !advance(b,this.seat,a.action,this.mode==='solo'))throw Error('回合已变化，请核对棋盘')
      if(this.mode==='online'&&this.seat===2){
        if(this.pending)throw Error('等待主位确认')
        this.pending=a.action
        this.link.send({type:'request',session:this.id,version:b.version,action:a.action})
      }else this.commit(this.seat,a.action)
      return this.state()
    }
    if(this.busy||this.mode!=='idle')throw Error('请先离开上一局')
    this.busy=true
    const epoch=this.epoch
    try{
      if(a.op==='solo'){
        this.mode='solo';this.id=randomUUID();this.board=start(a.game)
      }else{
        const stage=a.op==='stage'?await this.s.native.stage(this.s.life!.signal):undefined
        if(epoch!==this.epoch||a.op==='stage'&&!stage)throw Error('请先连接双宠舞台')
        this.mode='waiting'
        if(a.op==='host'||stage?.role==='host'){
          if(!('game' in a))throw Error('请选择游戏')
          this.choice=a.game
          const code=await this.link.listen('主座',stage?.stagePort)
          if(epoch===this.epoch&&this.mode==='waiting')this.code=code
        }else{
          await this.link.join('客座','code' in a?a.code:'',stage?.stagePort)
        }
      }
      if(epoch===this.epoch)this.notify()
      return this.state()
    }catch{
      if(epoch===this.epoch){this.stop();this.notify()}
      throw Error('配对未完成，请核对配对码或舞台主副位')
    }finally{this.busy=false}
  }
}
