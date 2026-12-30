import {z} from 'zod'
import type {Shelf} from './shelf.ts'
import {safeTitle} from './footprint.ts'
import type {Track} from './song-source.ts'
import type {Preset} from './album.ts'

const kind=z.enum(['music','video','game'])
type Kind=z.infer<typeof kind>
const item=z.strictObject({kind,label:z.string().trim().min(1).max(18).regex(/^[\p{L}\p{N} ·-]+$/u)
  .refine(v=>safeTitle(v)===v),score:z.int().min(1).max(99),pinned:z.boolean()})
const change=z.discriminatedUnion('op',[
  z.strictObject({op:z.enum(['pin','remove']),kind,label:item.shape.label}),
  z.strictObject({op:z.enum(['clear','list'])})
])
type Interest=z.infer<typeof item>
const subjects=['萌宠','大熊猫','小猫','风景','自然','山野','天文','科普','手工','烘焙','美食','旅行','动画','搞笑','游戏','摄影']
const fishSubjects=['狼人杀','桌游','鲸鱼','海洋','读书','探店','悬疑','电影',...subjects]
const genres=['钢琴','纯音乐','轻音乐','民谣','摇滚','爵士','古风','交响','电子','国风','流行','治愈']

export class Interests{
  private items:Interest[]
  constructor(private shelf:Shelf,private hidden:()=>boolean,private preset?:Preset){
    this.items=z.array(item).max(36).catch([]).parse(shelf.read('interests',[]))
  }
  private save(){
    this.items.sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.score-a.score)
    this.items=this.items.filter((a,i,list)=>list.slice(0,i).filter(v=>v.kind===a.kind).length<12)
    this.shelf.save('interests',this.items)
  }
  learn(kind:Kind,label:string,points=1){
    if(this.hidden()||!item.shape.label.safeParse(label).success)return
    const existing=this.items.find(i=>i.kind===kind&&i.label===label)
    if(existing)existing.score=Math.min(99,existing.score+points)
    else this.items.unshift({kind,label,score:points,pinned:false})
    this.save()
  }
  music(t:Track,points=1){
    if(t.bvid.startsWith('local:'))return
    if(t.bvid.startsWith('ne:'))this.learn('music',t.author.split(' / ')[0],points)
    for(const genre of genres)if(t.title.includes(genre))this.learn('music',genre,points)
  }
  video(title:string){
    const tag=(this.preset==='sushifish'?fishSubjects:subjects).find(t=>title.includes(t))
    if(tag)this.learn('video',tag)
  }
  preferred(kind:Kind){
    return this.hidden()?undefined:this.items.find(i=>i.kind===kind)?.label
  }
  panel(raw:unknown){
    const a=change.parse(raw)
    if(this.hidden()&&a.op!=='clear')return {items:[],hidden:true}
    if(a.op==='clear')this.items=[]
    else if('label' in a){
      if(a.kind==='game'&&!['五子棋','四子棋'].includes(a.label))throw Error('请选择可自玩的棋类')
      this.items=this.items.filter(i=>i.kind!==a.kind||i.label!==a.label)
      if(a.op==='pin')this.items.unshift({kind:a.kind,label:a.label,score:99,pinned:true})
    }
    if(a.op!=='list')this.save()
    return {items:structuredClone(this.items),hidden:false}
  }
}
