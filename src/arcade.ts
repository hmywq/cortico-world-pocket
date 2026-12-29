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
class StageOffline extends Error {}
const input=z.discriminatedUnion('op',[
  z.strictObject({op:z.enum(['state','leave','replay'])}),
  z.strictObject({op:z.literal('mini'),game:z.string().max(24)}),
  z.strictObject({op:z.literal('pick'),session,version,cell:z.int().min(0).max(35)}),
  z.strictObject({op:z.enum(['host','stage','solo','versus']),game}),
  z.strictObject({op:z.literal('join'),code:z.string().trim().max(48)}),
  z.strictObject({op:z.literal('act'),session,version,action})
])
export class Arcade {
  private link=new PairLink('arcade',packet,()=>this.ready(),p=>this.receive(p),()=>this.offline())
  private board?:Board
  private seat:Seat=1
  private mode:'idle'|'solo'|'versus'|'waiting'|'online'|'lost'='idle'
  private petGame=false
  private code?:string
  private id=''
  private pending?:Action
  private choice?:Game
  private timer?:NodeJS.Timeout
  private epoch=0
  private busy=false
  constructor(private s:PocketSession){}
  get playing(){return this.s.games.playing||this.mode==='waiting'||!!this.board&&this.mode!=='lost'&&this.board.result===undefined}
  get activity(){return this.board}
  private state(){
    return {petSolo:this.mode==='solo'&&this.petGame,games:this.s.games.list(),mini:this.s.games.state(),mode:this.mode,seat:this.seat,session:this.id,board:this.board,code:this.code,choice:this.choice}
  }
  private notify(){
    this.s.send({type:'arcade'})
  }
  stop(){
    this.epoch++;this.s.games.clear();this.link.close();clearTimeout(this.timer);this.petGame=false;this.auto=false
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
    const b=this.board!,solo=this.mode==='solo'||this.mode==='versus'
    const next=advance(b,seat,action,solo)
    if(!next)return false
    if(this.link.isHost)this.link.send({type:'state',session:this.id,seat,action,version:b.version})
    this.board=next
    if(next.result!==undefined&&b.result===undefined){
      const result=next.result===0?'平':next.result===(this.mode==='versus'?2:this.seat)?'胜':'负'
      const name=next.game==='four'?'四子棋':'五子棋'
      const summary=name+' · '+(this.mode==='versus'?'同屏':solo?'单机':'联机')+' · '+result
      this.s.record('game',summary)
      this.s.rhythm?.interests.learn('game',name)
      if(this.petGame||this.mode==='versus')this.s.rhythm?.share('game',summary)
    }
    this.notify()
    clearTimeout(this.timer)
    if(solo&&next.result===undefined&&(next.turn===2||this.auto)){
      this.timer=setTimeout(()=>{
        if(this.board===next&&(this.mode==='solo'||this.mode==='versus')&&(next.turn===2||this.auto))
          this.commit(next.turn,{op:'move',cell:robot(next)})
      },this.mode==='versus'?1700:this.auto?470:360).unref()
    }
    return true
  }
  private auto=false
  async stroll(game:Game){
    const state=await this.panel({op:'solo',game},true)
    if(this.board!==state.board||!this.board)return
    this.auto=true
    this.commit(1,{op:'move',cell:robot(this.board)})
  }
  takeOver(){this.auto=false}
  finishStroll(){if(this.auto){this.stop();this.notify()}}
  async panel(raw:unknown,pet=false){
    const a=input.parse(raw)
    if(a.op==='state')return this.state()
    if(pet&&(this.mode!=='idle'||this.s.games.state())&&!this.petGame&&this.mode!=='versus')throw Error('请保留主人当前对局')
    if(a.op==='leave'){this.stop();this.notify();return this.state()}
    if(a.op==='mini'||a.op==='pick'||a.op==='replay'){
      if(this.mode!=='idle'||this.busy)throw Error('请先离开上一局')
      if(a.op==='pick'){
        this.s.games.move(a.cell,a.version,a.session)
        const m=this.s.games.state()
        if(this.petGame&&m?.result)this.s.rhythm?.share('game',m.name+' · 单机 · '+m.result)
      }
      else{
        const id=a.op==='mini'?a.game:this.s.games.state()?.id
        if(!id)throw Error('请先开局')
        this.s.games.start(id);this.petGame=pet
      }
      this.notify();return this.state()
    }
    if(this.s.games.state())throw Error('请先回到大厅')
    if(a.op==='act'){
      const b=this.board
      const seat=pet&&this.mode==='versus'?2:this.seat
      if(!b||!['solo','versus','online'].includes(this.mode)||a.session!==this.id||b.version!==a.version||
        !advance(b,seat,a.action,this.mode!=='online'))throw Error('回合已变化，请核对棋盘')
      if(!pet&&this.mode==='solo')this.petGame=false
      this.takeOver()
      if(this.mode==='online'&&this.seat===2){
        if(this.pending)throw Error('等待主位确认')
        this.pending=a.action
        this.link.send({type:'request',session:this.id,version:b.version,action:a.action})
      }else this.commit(seat,a.action)
      return this.state()
    }
    if(this.busy||this.mode!=='idle')throw Error('请先离开上一局')
    this.busy=true
    const epoch=this.epoch
    try{
      if(a.op==='solo'||a.op==='versus'){
        this.mode=a.op;this.id=randomUUID();this.board=start(a.game);this.petGame=pet;this.auto=false
      }else{
        const stage=a.op==='stage'?await this.s.native.stage(this.s.life!.signal):undefined
        if(epoch!==this.epoch)throw Error('配对已取消')
        if(a.op==='stage'&&!stage)throw new StageOffline('请先连接双宠舞台')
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
    }catch(error){
      if(epoch===this.epoch){this.stop();this.notify()}
      if(error instanceof StageOffline)throw error
      throw Error('配对未完成，请核对配对码或舞台主副位')
    }finally{this.busy=false}
  }
}
