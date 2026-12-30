import {randomInt,randomUUID} from 'node:crypto'
import {z} from 'zod'

// Trusted in-process modules keep their own private state. Only a validated board leaves this registry.
export interface GameView{
  cells:string[],disabled?:number[],status:string,result?:'胜'|'负'|'平'
}
export interface PocketGame{
  id:string,name:string,columns:number,help:string
  start:()=>{view:()=>GameView,move:(cell:number)=>void}
}
const key=z.string().regex(/^[a-z][a-z0-9_-]{1,22}$/)
const label=z.string().trim().min(1).max(12).regex(/^[\p{L}\p{N} ·]+$/u)
const meta=z.object({id:key,name:label,columns:z.int().min(2).max(6),help:z.string().trim().min(1).max(45)})
const board=z.object({cells:z.array(z.string().max(6)).min(2).max(36),status:z.string().max(50),
  disabled:z.array(z.int().min(0).max(35)).max(36).optional(),result:z.enum(['胜','负','平']).optional()})
const lines=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]
const three:PocketGame={id:'three',name:'井字棋',columns:3,help:'你执圈，先连三格获胜',start(){
  const cells=Array<string>(9).fill('')
  const win=(piece:string)=>lines.some(l=>l.every(i=>cells[i]===piece))
  const result=()=>win('○')?'胜':win('×')?'负':cells.every(Boolean)?'平':undefined
  const usual=[4,0,2,6,8,1,3,5,7]
  function finish(piece:string){
    return usual.find(i=>{
      if(cells[i])return false
      cells[i]=piece
      const ok=win(piece);cells[i]=''
      return ok
    })
  }
  return {view:()=>({cells,status:'你执 ○ · 棋手执 ×',disabled:cells.flatMap((c,i)=>c?[i]:[]),result:result()}),
    move(i){cells[i]='○';if(!result())cells[finish('×')??finish('○')??usual.find(n=>!cells[n])!]='×'}}
}}
const memory:PocketGame={id:'pairs',name:'记忆翻牌',columns:4,help:'翻开两张相同的牌，24 次内配齐',start(){
  const faces=[...'☀☂★✿☕♬☀☂★✿☕♬'],done=new Set<number>()
  for(let i=faces.length-1;i>0;i--){
    const j=randomInt(i+1)
    ;[faces[i],faces[j]]=[faces[j],faces[i]]
  }
  let seen:number[]=[],tries=0
  return {view(){
    const disabled=[...done,...(seen.length===1?seen:[])]
    return {cells:faces.map((c,i)=>done.has(i)||seen.includes(i)?c:''),
      disabled,status:'已配 '+done.size/2+' / 6 · 还可尝试 '+(24-tries)+' 次',
      result:done.size===12?'胜':tries>=24?'负':undefined}
  },move(i){
    if(seen.length===2)seen=[]
    seen.push(i)
    if(seen.length===2){
      tries++
      if(faces[seen[0]]===faces[i]){seen.forEach(n=>done.add(n));seen=[]}
    }
  }}
}}

export class GameRegistry{
  private games=new Map<string,PocketGame>()
  private current?:{game:PocketGame,run:ReturnType<PocketGame['start']>,id:string,moves:number,view:GameView}
  constructor(private record:(name:string,result:string)=>void,private notify:()=>void){
    this.register(three);this.register(memory)
  }
  register(game:PocketGame){
    const spec=meta.parse(game)
    if(typeof game.start!=='function'||this.games.has(spec.id)||['four','gomoku','constructor','prototype'].includes(spec.id))throw Error('游戏声明无效或编号重复')
    const registered={...spec,start:game.start}
    this.games.set(spec.id,registered)
    this.notify()
    return ()=>{
      if(this.games.get(spec.id)!==registered)return
      this.games.delete(spec.id)
      if(this.current?.game.id===spec.id)this.clear()
      this.notify()
    }
  }
  clear(){this.current=undefined}
  get playing(){return !!this.current&&!this.current.view.result}
  list(){return [...this.games.values()].map(g=>meta.parse(g))}
  state(){
    const c=this.current
    return c?{...meta.parse(c.game),...structuredClone(c.view),moves:c.moves,version:c.moves+1,session:c.id}:undefined
  }
  private validate(game:PocketGame,view:GameView){
    const data=board.parse(view)
    if(data.cells.length%game.columns||data.disabled?.some(i=>i>=data.cells.length))throw Error('棋盘尺寸无效')
    return data
  }
  private fail(message:string):never{
    this.clear();this.notify()
    throw Error(message+'，已返回大厅')
  }
  start(id:string){
    const game=this.games.get(id)
    if(!game||this.playing)throw Error('请先回大厅选择有效游戏')
    try{
      const run=game.start(),view=this.validate(game,run.view())
      if(view.result||typeof run.move!=='function')throw Error('开局状态无效')
      this.current={game,run,view,id:randomUUID(),moves:0}
    }catch{this.fail('小游戏开局失败')}
  }
  move(cell:number,version:number,id:string){
    const c=this.current
    if(!c||c.id!==id||version!==c.moves+1||c.view.result||!Number.isInteger(cell)||cell<0||
      cell>=c.view.cells.length||c.view.disabled?.includes(cell))throw Error('请核对棋盘')
    try{
      c.run.move(cell)
      c.view=this.validate(c.game,c.run.view());c.moves++
    }catch{this.fail('小游戏运行异常')}
    if(c.view.result)this.record(c.game.name,c.view.result)
  }
}
