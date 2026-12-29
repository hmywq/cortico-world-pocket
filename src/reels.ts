import {picks} from './channels.ts'
import {z} from 'zod'
import type {Film} from './library.ts'
import type {Args,PocketSession} from './session.ts'

const source=z.discriminatedUnion('source',[
  z.strictObject({source:z.literal('featured'),q:z.string().max(48).optional()}),
  z.strictObject({source:z.literal('local'),folder:z.uuid().optional()}),
  z.strictObject({source:z.literal('bili'),q:z.string().trim().min(1).max(48).regex(/^[^\p{C}]+$/u)})
])
export type Reel={index:number,total:number,label:string,stroll:boolean,direction:number}
type Clip={id:string}|{bvid:string,title:string}

export function clips(items:unknown){
  const ids=new Set<string>()
  const result:Clip[]=[]
  for(const item of z.array(z.unknown()).parse(items)){
    const v=z.object({bvid:z.string().regex(/^BV[\da-zA-Z]{10}$/),title:z.string(),duration:z.string()}).safeParse(item)
    if(!v.success)continue
    const {bvid,duration,title}=v.data
    const seconds=duration.split(':').reduce((n,s)=>n*60+Number(s),0)
    if(!/^\d{1,3}:[0-5]?\d$/.test(duration)||!seconds||seconds>180||ids.has(bvid))continue
    ids.add(bvid)
    result.push({bvid,title:title.replace(/\p{C}/gu,' ').trim().slice(0,75)||bvid})
  }
  return result
}

export class Reels {
  private queue:Clip[]=[]
  private query=''
  private cursor?:string
  private label=''
  private index=0
  private generation=0
  private loading=false
  private stroll=false
  private moves=0
  constructor(private s:PocketSession,private local:(folder?:string)=>Promise<Film[]>,
    private play:(clip:Clip,reel:Reel)=>Promise<unknown>){}
  clear(){
    this.generation++;this.queue=[];this.cursor=undefined;this.loading=false
  }
  async open(input:Args,stroll=false){
    const a=source.parse(input)
    this.clear()
    const run=this.generation
    this.query=a.source==='bili'?a.q:''
    this.stroll=stroll;this.moves=0
    this.label=this.query?'B 站 · '+this.query:'本地片库'
    if(a.source==='local'){
      const files=await this.local(a.folder)
      if(run!==this.generation)return
      this.queue=files.map(({id})=>({id}))
    }else{
      if(a.source==='bili')try{await this.more(run)}catch{if(run!==this.generation)return}
      if(!this.queue.length){
        this.label=a.source==='featured'?'B 站 · 精选':'访客搜索暂不可用 · 精选'
        this.queue=picks(a.q);this.cursor=undefined
      }
    }
    if(run!==this.generation||!this.s.life||this.s.phone.state().app!=='cinema')return
    if(!this.queue.length)return {empty:true}
    return this.move(0)
  }
  private async more(run:number){
    const {items,more:cursor}=await this.s.reader.read({kind:'bili',q:this.query,cursor:this.cursor},AbortSignal.any([this.s.life!.signal,AbortSignal.timeout(5200)]))
    if(run!==this.generation)return
    this.cursor=typeof cursor==='string'&&this.queue.length<100?cursor:undefined
    const known=new Set(this.queue.map(i=>'bvid' in i?i.bvid:''))
    this.queue.push(...clips(items??[]).filter(i=>'bvid' in i&&!known.has(i.bvid)))
  }
  async move(direction:number,ended=false){
    if(!this.queue.length||this.loading)return
    if(ended&&this.stroll&&this.moves>=Math.min(3,this.queue.length))return
    this.loading=true
    const run=this.generation
    try{
      if(direction===1&&this.index+1===this.queue.length&&this.cursor){
        try{await this.more(run)}catch{if(run===this.generation)this.cursor=undefined}
      }
      if(run!==this.generation)return
      const total=this.queue.length
      this.index=direction?(this.index+direction+total)%total:0
      this.moves++
      return await this.play(this.queue[this.index],{index:this.index,total,label:this.label,stroll:this.stroll,direction})
    }finally{if(run===this.generation)this.loading=false}
  }
}
