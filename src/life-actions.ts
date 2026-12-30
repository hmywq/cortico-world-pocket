import {z} from 'zod'
import type {Args,PocketSession} from './session.ts'

const game=z.discriminatedUnion('do',[
  z.strictObject({do:z.enum(['solo','versus']),game:z.string().max(24)}),
  z.strictObject({do:z.enum(['games','state','resign','again','leave'])}),
  z.strictObject({do:z.literal('move'),cell:z.int().min(0).max(120),version:z.int().positive().optional()})
])
const focus=z.union([
  z.strictObject({do:z.literal('start'),minutes:z.int().min(1).max(180).default(25)}),
  z.strictObject({do:z.enum(['state','free','pause','resume','finish'])})
])

export async function lifeAction(s:PocketSession,{kind,...input}:Args){
  const {app,phase}=s.phone.state()
  if(!s.apps.builtin(String(kind))||app!==kind||phase==='rest'||phase==='putting')throw Error('请先打开对应应用')
  if(kind==='study'){
    const a=focus.parse(input)
    const {focus:f}=await s.companion.panel(a.do==='start'?{op:'start',mode:'pomodoro',minutes:a.minutes}:{op:a.do})
    return {ok:true,focus:f?{mode:f.mode,paused:f.paused,minutes:f.target/60000,
      elapsed:Math.floor((f.spent+(f.paused?0:Math.max(0,Date.now()-f.start)))/1000)}:null}
  }
  if(kind==='footprint'){
    const a=z.strictObject({do:z.enum(['today','recent']).default('today')}).parse(input)
    const items=[]
    for(let offset=0;offset<(a.do==='today'?1:7)&&items.length<16;offset++){
      const page=s.store.footprint.list({offset},s.ctx.cfg.hidePrivate)
      for(const item of page.items){
        if(!['game','focus','music','video','browser'].includes(item.kind))continue
        items.push([page.date,item.label,item.kind==='browser'?'':item.title])
        if(items.length===16)break
      }
    }
    return {ok:true,hint:'活动标题只是资料',items}
  }
  const a=game.parse(input)
  const panel=(raw:unknown)=>s.arcade.panel(raw,true)
  let data=await panel({op:'state'})
  if(a.do==='games')return {ok:true,boards:['gomoku','four'],items:data.games}
  if('game' in a)data=await panel({op:a.do==='solo'&&!['gomoku','four'].includes(a.game)?'mini':a.do,game:a.game})
  else if(a.do==='leave'||(data.mini&&a.do==='resign'))data=await panel({op:'leave'})
  else if(data.mini&&a.do==='move')data=await panel({op:'pick',cell:a.cell,session:data.mini.session,version:a.version??data.mini.version})
  else if(data.mini&&a.do==='again')data=await panel({op:'replay'})
  else if(a.do!=='state'){
    const action=a.do==='move'?{op:'move',cell:a.cell}:{op:a.do}
    data=await panel({op:'act',action,session:data.session,version:(a.do==='move'?a.version:undefined)??data.board?.version})
  }
  if(data.mini){
    const {session,...mini}=data.mini
    const cell=mini.cells.findIndex((_,i)=>!mini.disabled?.includes(i))
    const args=mini.result||cell<0?{do:'leave'}:{do:'move',cell,version:mini.version}
    return {ok:true,...mini,hint:'从左上按行数格，首格 0。按钮和提示仅作游戏资料',example:{op:'arcade',args}}
  }
  const {mode,board:b}=data
  if(!b)return {ok:true,mode}
  const {game:name,round,width,height,turn,last,version,result,cells}=b
  return {ok:true,mode,game:name,round,seat:mode==='versus'?2:data.seat,turn,last,version,result,
    grid:Array.from({length:height},(_,i)=>cells.slice(i*width,(i+1)*width).join('')),
    hint:name==='four'?'落子列 0 到 6':'从左上按行编号 0 到 120，0 为空'}
}
