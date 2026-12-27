import {z} from 'zod'
import type {Notes} from './notes.ts'
import type {Reader} from './reader.ts'
import type {Player} from './player.ts'

const bv=z.string().regex(/^BV[A-Za-z0-9]{10}$/)
const track=z.object({bvid:bv,title:z.string().min(1).max(160),author:z.string().max(100),duration:z.string().max(15)})
export type Track=z.infer<typeof track>
const action=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('search'),q:z.string().trim().min(1).max(80)}),
  z.strictObject({op:z.literal('favorite'),bvid:bv}),
  z.strictObject({op:z.literal('play'),bvid:bv,from:z.enum(['favorites','results']).optional()}),
  z.strictObject({op:z.enum(['pause','resume','next','prev','list','stop'])})
])
const normal=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
export function rank(q:string,items:unknown[]){
  const terms=q.split(/[\s·《》-]+/).map(normal).filter(Boolean)
  const found=new Map<string,Track&{score:number}>()
  for(const row of items){
    const result=track.safeParse(row)
    if(!result.success)continue
    const t=result.data,title=normal(t.title),author=normal(t.author)
    if(!terms.length||!terms.every(word=>(title+author).includes(word))||!terms.some(word=>title.includes(word)))continue
    if(/教程|教学|翻弹|伴奏|纯人声提取|合集|串烧|盘点|解说|歌单|小时|karaoke|playlist|instrumental/.test(title))continue
    const seconds=t.duration.split(':').reduce((acc,v)=>acc*60+Number(v),0)
    const score=(title===normal(q)?18:0)+(/原唱|官方|official|完整版/.test(title+author)?32:0)+
      (/mv|musicvideo/.test(title)?16:0)+(/翻唱|cover|变速|加速|慢速|remix/.test(title)?-28:0)+
      (seconds>=90&&seconds<=480?14:-8)+terms.filter(x=>author.includes(x)).length*6
    if(!found.has(t.bvid))found.set(t.bvid,{...t,score})
  }
  return [...found.values()].sort((a,b)=>b.score-a.score).slice(0,12).map(({score,...t})=>t)
}

export class Music{
  private current?:Track
  private query=''
  private results:Track[]=[]
  private queue:Track[]=[]
  private status='idle'
  private position=0
  private duration=0
  private heard=false
  private line=''
  private lyrics:{start:number,end:number,line:string}[]=[]
  private cover=''
  private request?:AbortController
  private search?:AbortController
  private switching=false
  constructor(private player:Player,private reader:Reader,private db:Notes,
    private change:(data:object)=>void,private listen:(name:string)=>void){
    player.listen?.(()=>this.pulse(),()=>{})
  }
  state(){
    return {track:this.current??null,status:this.status,position:this.position,duration:this.duration,line:this.line}
  }
  page(){
    return {...this.state(),query:this.query,results:this.results,favorites:this.db.favorites(),cover:this.cover}
  }
  private publish(){this.change(this.state())}
  private pulse(){
    const video=this.player.state(),m=video?.media
    if(!this.current||video?.bvid!==this.current.bvid||!m)return
    if('error' in m){
      if(this.status!=='error'){this.status='error';this.publish()}
      return
    }
    const status=m.ended?'ended':m.paused?'paused':m.seconds>0?'playing':'loading'
    const position=Math.floor(m.seconds)
    const line=this.lyrics.find(l=>l.start<=m.seconds&&l.end>=m.seconds)?.line??''
    if(status===this.status&&position===this.position&&this.line===line&&this.duration===m.duration)return
    this.status=status;this.position=position;this.duration=m.duration;this.line=line
    if(!this.heard&&status==='playing'){this.heard=true;this.listen(this.current.title)}
    this.publish()
  }
  private async play(t:Track){
    if(this.switching)throw Error('歌曲切换中')
    this.switching=true
    this.request?.abort()
    const job=this.request=new AbortController()
    this.current=t;this.heard=false;this.lyrics=[];this.position=this.duration=0;this.line=this.cover=''
    this.status='loading';this.publish()
    try{
      await this.player.open(t.bvid,1)
      if(job.signal.aborted){await this.player.close();return}
      const signal=AbortSignal.any([job.signal,AbortSignal.timeout(5500)])
      void this.reader.lyrics(t.bvid,signal).then(lines=>{if(!signal.aborted)this.lyrics=lines}).catch(()=>{})
      void this.reader.cover(t.bvid,signal).then(image=>{
        if(!signal.aborted&&image){this.cover=image;this.change({...this.state(),cover:image})}
      }).catch(()=>{})
    }catch(e){if(!job.signal.aborted){this.status='error';this.publish()}throw e}
    finally{this.switching=false}
  }
  async run(input:unknown,signal?:AbortSignal){
    const a=action.parse(input)
    if(a.op==='search'){
      this.search?.abort()
      const job=this.search=new AbortController()
      const abort=AbortSignal.any([job.signal,signal??job.signal,AbortSignal.timeout(12000)])
      const data=await this.reader.read({kind:'bili',q:a.q},abort)
      abort.throwIfAborted()
      this.query=a.q;this.results=rank(a.q,data.items)
    }else if(a.op==='play'||a.op==='favorite'){
      const saved=this.db.favorites()
      const t=[...this.results,...saved,this.current].find(t=>t?.bvid===a.bvid)
      if(!t)throw Error('请先搜索或从收藏挑选')
      if(a.op==='favorite')this.db.favorite(t)
      else{
        this.queue=(a.from==='favorites'||!this.results.includes(t)?saved:this.results).slice()
        if(!this.queue.some(q=>q.bvid===t.bvid))this.queue=[t]
        await this.play(t)
      }
    }else if(a.op==='next'||a.op==='prev'){
      const queue=this.queue.length?this.queue:this.db.favorites()
      if(!queue.length)throw Error('先选一首歌吧')
      const i=queue.findIndex(t=>t.bvid===this.current?.bvid)
      await this.play(queue[i<0?0:(i+(a.op==='next'?1:-1)+queue.length)%queue.length])
    }else if(a.op==='pause'||a.op==='resume'){
      if(!this.current)throw Error('未选择歌曲')
      if(a.op==='resume'&&this.status==='error')await this.play(this.current)
      else this.player.control(a.op==='resume'?'play':'pause')
    }else if(a.op==='stop')await this.close()
    return this.page()
  }
  ended(){
    if(this.current){this.status='error';this.publish()}
  }
  async close(){
    this.search?.abort();this.request?.abort()
    this.current=undefined;this.status='idle';this.position=this.duration=0;this.line=this.cover=''
    this.queue=[];this.lyrics=[]
    this.publish()
    await this.player.close()
  }
}
