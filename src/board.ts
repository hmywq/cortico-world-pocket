export type Game='gomoku'|'four'
export type Seat=1|2
export const other=(p:Seat):Seat=>p===1?2:1
export type Action={op:'move',cell:number}|{op:'resign'}|{op:'again'}
export type Board={
  game:Game,width:number,height:number,cells:number[],turn:Seat,version:number,round:number,
  last:number,moves:number,line:number[],result?:0|Seat,resigned?:Seat,again?:Seat
}
export function start(game:Game,round=1,version=1):Board{
  const [width,height]=game==='four'?[7,6]:[11,11]
  return {game,width,height,cells:Array(width*height).fill(0),turn:round%2?1:2,
    version,round,last:-1,moves:0,line:[]}
}
const directions=[[1,0],[0,1],[1,1],[-1,1]]
function winning(b:Board,pos:number,player:Seat){
  const {width:w,height:h,cells}=b,x=pos%w,y=Math.floor(pos/w)
  for(const [dx,dy] of directions){
    const line=[pos]
    for(const sign of [-1,1]){
      let i=x+dx*sign,j=y+dy*sign
      while(i>=0&&i<w&&j>=0&&j<h&&cells[i+j*w]===player){
        line.push(i+j*w);i+=dx*sign;j+=dy*sign
      }
    }
    if(line.length>=(b.game==='four'?4:5))return line
  }
  return []
}
function landing(b:Board,cell:number){
  if(!Number.isInteger(cell)||cell<0||cell>=(b.game==='four'?b.width:b.cells.length))return -1
  if(b.cells[cell])return -1
  if(b.game==='four')while(b.cells[cell+b.width]===0)cell+=b.width
  return cell
}

// Both seats reconstruct a board from validated actions. No remote board or score is trusted.
export function advance(b:Board,seat:Seat,a:Action,solo=false):Board|undefined{
  const version=b.version+1
  if(a.op==='again'){
    if(b.result===undefined||b.again===seat)return
    return solo||b.again?start(b.game,b.round+1,version):{...b,again:seat,version}
  }
  if(b.result!==undefined)return
  if(a.op==='resign')return {...b,result:other(seat),resigned:seat,version}
  if(b.turn!==seat)return
  const last=landing(b,a.cell)
  if(last<0)return
  const cells=b.cells.slice()
  cells[last]=seat
  const next:Board={...b,cells,turn:other(seat),moves:b.moves+1,last,version}
  next.line=winning(next,last,seat)
  if(next.line.length)next.result=seat
  else if(next.moves===cells.length)next.result=0
  return next
}

// Score every unblocked segment through a candidate, including gaps and open ends.
function pattern(b:Board,pos:number,side:Seat){
  const {cells,width:w,height:h}=b,n=b.game==='four'?4:5
  const x=pos%w,y=Math.floor(pos/w)
  let value=0
  for(const [dx,dy] of directions){
    for(let d=0;d<n;d++){
      const i=x-d*dx,j=y-d*dy,end=i+(n-1)*dx
      if(i<0||i>=w||j<0||end<0||end>=w||j+(n-1)*dy>=h)continue
      let count=1
      for(let k=0;k<n;k++){
        const cell=cells[i+j*w+k*(dx+dy*w)]
        if(cell&&cell!==side){count=0;break}
        if(cell)count++
      }
      if(count===n)return 1e7
      if(count)value+=[0,1,12,180,4200][count]
    }
  }
  return value
}
function candidates(b:Board){
  const out:{cell:number,score:number}[]=[],four=b.game==='four'
  for(let cell=0;cell<(four?b.width:b.cells.length);cell++){
    const pos=landing(b,cell)
    if(pos<0)continue
    const attack=pattern(b,pos,b.turn),defence=pattern(b,pos,other(b.turn))
    if(attack>=1e7)return [{cell,score:1e8}]
    const center=Math.abs(pos%b.width-(b.width-1)/2)
    out.push({cell,score:attack+.94*defence-center})
  }
  return out.sort((a,b)=>b.score-a.score).slice(0,10)
}
export function robot(b:Board){
  if(b.result!==undefined)throw Error('本局已结束')
  if(!b.moves)return b.game==='four'?3:60
  function choose(board:Board,depth:number){
    let best=-Infinity,pick=-1
    for(const {cell,score} of candidates(board)){
      const next=advance(board,board.turn,{op:'move',cell})!
      const rank=next.result===0?0:next.result?1e8:depth?score-.78*choose(next,depth-1).best:score
      if(rank>best){best=rank;pick=cell}
    }
    return {best,pick}
  }
  return choose(b,b.game==='four'?3:1).pick
}
