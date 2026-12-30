import {z} from 'zod'
import type {Notes} from './notes.ts'
import type {Reader} from './reader.ts'
import type {Player} from './player.ts'
import type {Library} from './library.ts'
import {asReadError} from './surf/network.ts'
import {normal,rank,terms,trackId,type Track} from './song-source.ts'
export {rank,type Track} from './song-source.ts'

const list=z.string().trim().min(1).max(24).regex(/^[^\p{C}<>]+$/u)
const mode=z.enum(['order','loop','one','shuffle'])
const action=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('search'),q:z.string().trim().min(1).max(80),source:z.enum(['auto','netease','bili','local']).default('auto')}),
  z.strictObject({op:z.literal('favorite'),bvid:trackId}),
  z.strictObject({op:z.literal('play'),bvid:trackId,from:z.enum(['favorites','results','playlist','local']).optional(),list:list.optional()}),
  z.strictObject({op:z.literal('mode'),mode}),
  z.strictObject({op:z.literal('create'),name:list}),
  z.strictObject({op:z.enum(['add','remove']),list,bvid:trackId}),
  z.strictObject({op:z.literal('playlist'),from:z.enum(['favorites','playlist','local']).optional(),list:list.optional()}),
  z.strictObject({op:z.literal('list'),list:list.optional()}),
  z.strictObject({op:z.enum(['pause','resume','next','prev','refresh','stop'])})
])
type Playlist={name:string,items:Track[]}
const sourceName=(t:Track)=>t.bvid.startsWith('ne:')?'网易云':t.bvid.startsWith('local:')?'本地':'B 站'
const playable=(items:Track[])=>items.filter(t=>!/翻唱|cover|原唱[:：]|改编|二创|剪辑|翻自/i.test(t.title))
export class Music{
  private current?:Track
  private actual?:Track
  private query=''
  private searchSource='auto'
  private results:Track[]=[]
  private queue:Track[]=[]
  private status='idle'
  private position=0
  private seconds=0
  private paused=false
  private muted=false
  private duration=0
  private heard=false
  private line=''
  private lyrics:{start:number,end:number,line:string}[]=[]
  private cover=''
  private request?:AbortController
  private search?:AbortController
  private switching=false
  private timer?:NodeJS.Timeout
  private playlists:Playlist[]
  private mode:z.infer<typeof mode>
  private hint=''
  private resolving=false
  private local:Track[]=[]
  private scanned=false
  constructor(private player:Player,private reader:Reader,private db:Notes,
    private change:(data:object)=>void,private listen:(name:string,track:Track)=>void,private audio?:Library,
    private collected?:(track:Track,created:boolean)=>void){
    this.playlists=db.shelf.read<Playlist[]>('playlists',[])
    this.mode=mode.catch('order').parse(db.shelf.read('playmode','order'))
    player.listen?.(()=>this.pulse(),()=>{})
  }
  setQuiet(quiet:boolean){this.player.setQuiet?.(quiet)}
  state(){
    return {track:this.current??null,status:this.status,position:this.position,seconds:this.seconds,muted:this.muted,duration:this.duration,line:this.line,
      mode:this.mode,source:this.actual?sourceName(this.actual):'',hint:this.hint}
  }
  page(){
    return {...this.state(),query:this.query,searchSource:this.searchSource,results:this.results,favorites:this.db.favorites(),cover:this.cover,
      playlists:this.playlists,local:this.local}
  }
  private async scan(force=false){
    if(!this.audio||this.scanned&&!force)return
    const files=await this.audio.scan()
    this.local=files.map(f=>{
      const parts=f.title.split(' - ')
      return {bvid:'local:'+f.id,title:parts.pop()!,author:parts.join(' / ')||'本地音乐',duration:''}
    })
    this.scanned=true
  }
  private publish(){this.change(this.state())}
  private deadline(){
    clearTimeout(this.timer)
    if(!this.paused)this.timer=setTimeout(()=>this.ended('超时'),10500).unref()
  }
  private pulse(){
    const v=this.player.state(),m=v?.media
    if(!this.current||!this.actual||v?.bvid!==this.actual.bvid||!m||this.resolving||this.status==='ended'||this.status==='error')return
    if('error' in m){this.ended(m.error==='source'?'音源不可用':'播放失败');return}
    if(m.ended){
      clearTimeout(this.timer)
      this.status='ended';this.publish()
      void this.advance(1,true).catch(()=>{})
      return
    }
    const status=this.paused?'paused':m.seconds<=0?'loading':m.paused?'paused':'playing'
    this.seconds=m.seconds
    this.muted=m.muted
    const position=Math.floor(m.seconds)
    const line=this.lyrics.find((l,i)=>l.start<=m.seconds&&
      (m.seconds<l.end||i===this.lyrics.length-1&&m.seconds===l.end))?.line??''
    if(status===this.status&&position===this.position&&this.line===line&&this.duration===m.duration)return
    this.status=status;this.position=position;this.duration=m.duration;this.line=line
    if(status==='playing'||this.paused)clearTimeout(this.timer)
    else if(status==='loading')this.deadline()
    if(!this.heard&&status==='playing'){this.heard=true;this.listen(this.current.title,this.current)}
    this.publish()
  }
  private async open(t:Track,job:AbortController){
    if(job.signal.aborted)return
    this.actual=t
    this.resolving=false
    this.status='loading';this.publish()
    await this.player.open(t.bvid,1)
    if(job.signal.aborted){await this.player.close();return}
    if(this.actual!==t||this.resolving||this.status==='error')return
    if(!this.heard)this.deadline()
    const signal=AbortSignal.any([job.signal,AbortSignal.timeout(5500)])
    if(t.bvid.startsWith('local:'))return
    const ne=t.bvid.startsWith('ne:')
    const lines=ne?this.reader.songs.lyrics(t.bvid,signal):this.reader.lyrics(t.bvid,signal)
    void lines.then(data=>{if(!signal.aborted&&this.actual===t)this.lyrics=data}).catch(()=>{})
    const cover=ne?this.reader.songs.cover(t,signal):this.reader.cover(t.bvid,signal)
    void cover.then(image=>{
      if(!signal.aborted&&image&&this.actual===t){this.cover=image;this.change({...this.state(),cover:image})}
    }).catch(()=>{})
  }
  private async play(t:Track){
    if(this.switching)throw Error('歌曲切换中')
    this.switching=true
    clearTimeout(this.timer)
    this.request?.abort()
    const job=this.request=new AbortController()
    this.current=t;this.actual=undefined;this.heard=this.paused=this.muted=false;this.lyrics=[];this.seconds=this.position=this.duration=0;this.line=this.cover=this.hint=''
    this.status='loading';this.resolving=false;this.publish()
    try{
      if(t.restricted)await this.fallback(t,job)
      else await this.open(t,job)
    }catch(e){
      if(!job.signal.aborted)this.failed('播放器启动失败')
      throw e
    }finally{this.switching=false}
  }
  private failed(reason='播放失败'){
    clearTimeout(this.timer);this.resolving=false;this.status='error'
    const source=this.actual??this.current
    this.hint=reason==='播放器启动失败'?'播放器启动失败，请检查 Windows 播放组件和 WebView2':
      source?.bvid.startsWith('local:')?'请核对音频格式，或重新导入本地文件':
      source?.bvid.startsWith('BV')?'B 站'+reason+'，可换网易云搜索或选本地音乐':
      '网易云'+reason+'，没有匹配的同名版本，可打开原站或导入本地音频'
    this.publish()
    void this.player.close().catch(()=>{})
  }
  private async fallback(t:Track,job:AbortController,reason='音源不可用'){
    if(this.resolving)return
    this.resolving=true
    this.hint='正在核对同名版本';this.publish()
    await this.player.close()
    if(job.signal.aborted)return
    await this.scan()
    if(job.signal.aborted)return
    const local=this.local.find(x=>normal(x.title)===normal(t.title)&&normal(x.author)===normal(t.author)&&x.bvid!==t.bvid)
    let alt=local
    if(!alt&&t.bvid.startsWith('ne:')){
      const q=t.title+' '+t.author.split(' / ')[0]
      const rows=await this.reader.musicVideos(q,job.signal).catch(()=>[])
      const seconds=(duration:string)=>duration.split(':').reduce((n,v)=>n*60+Number(v),0)
      const artist=normal(t.author.split(' / ')[0])
      alt=playable(rank(q,rows)).find(x=>normal(x.title).includes(normal(t.title))&&
        Math.abs(seconds(x.duration)-seconds(t.duration))<=12&&
        (normal(x.author)===artist||/官方|official|音乐人/i.test(x.author)))
    }
    if(job.signal.aborted)return
    if(!alt){this.failed(reason);return}
    this.hint='已切换到'+sourceName(alt)+'同名版本'
    this.lyrics=[];this.line=''
    await this.open(alt,job)
  }
  ended(reason='播放失败'){
    const t=this.current,job=this.request
    if(!t||!job||job.signal.aborted||this.resolving||this.status==='error'||this.status==='ended')return
    clearTimeout(this.timer)
    if(this.actual===t&&!this.heard&&!t.bvid.startsWith('local:'))
      void this.fallback(t,job,reason).catch(()=>{if(!job.signal.aborted)this.failed()})
    else this.failed(reason)
  }
  private async advance(step:number,ended=false){
    if(ended&&this.mode==='one')return this.current?this.play(this.current):undefined
    const queue=this.queue.length?this.queue:this.db.favorites()
    if(!queue.length)throw Error('先选一首歌吧')
    const i=queue.findIndex(t=>t.bvid===this.current?.bvid)
    if(ended&&this.mode==='order'&&i===queue.length-1)return
    let index=i<0?0:(i+step+queue.length)%queue.length
    if(this.mode==='shuffle'&&queue.length>1){
      index=i<0?Math.floor(Math.random()*queue.length):(i+1+Math.floor(Math.random()*(queue.length-1)))%queue.length
    }
    await this.play(queue[index])
  }
  async run(input:unknown,signal?:AbortSignal){
    const a=action.parse(input)
    if(['search','list','refresh','playlist','play'].includes(a.op))await this.scan(a.op==='refresh')
    signal?.throwIfAborted()
    const saved=this.db.favorites()
    const custom='list' in a&&a.list?this.playlists.find(p=>p.name===a.list):undefined
    if('list' in a&&a.list&&!custom)throw Error('没有这个歌单')
    if(a.op==='search'){
      this.search?.abort()
      const job=this.search=new AbortController()
      const abort=AbortSignal.any([job.signal,signal??job.signal,AbortSignal.timeout(11000)])
      const words=terms(a.q)
      const match=(t:Track)=>{
        const text=normal(t.title+' '+t.author)
        return words.length>0&&words.every(w=>text.includes(w))
      }
      const local=this.local.filter(match)
      let rows:Track[]=[],failure=''
      const unavailable=(error:unknown)=>{
        const kind=asReadError(error).kind
        failure=kind==='timeout'?'搜索超时':kind==='access_denied'?'访客搜索受限':'搜索连接失败'
        return []
      }
      if(a.source==='auto'||a.source==='netease')rows=await this.reader.songs.search(a.q,abort).catch(unavailable)
      if(a.source==='bili'||a.source==='auto'&&!rows.length&&!local.length){
        const videos=await this.reader.musicVideos(a.q,abort).catch(unavailable)
        rows=playable(rank(a.q,videos))
      }
      job.signal.throwIfAborted()
      signal?.throwIfAborted()
      this.query=a.q;this.searchSource=a.source
      this.results=a.source==='auto'?[...rows,...local]:a.source==='local'?local:rows
      if(!this.results.length&&failure&&a.source==='auto')this.results=saved.filter(match)
      this.hint=this.results.length?'':a.source==='bili'?
        'B 站'+(failure||'未找到匹配单曲')+'，可换网易云或本地音乐':
        failure?'在线'+failure+'，可从收藏或本地音乐挑选':''
    }else if(a.op==='create'){
      if(a.name==='我喜欢'||this.playlists.some(x=>x.name===a.name)||this.playlists.length>=20)throw Error('请换个名称，最多 20 个歌单')
      this.playlists.push({name:a.name,items:[]})
      this.db.shelf.save('playlists',this.playlists)
    }else if(a.op==='mode'){
      this.mode=this.db.shelf.save('playmode',a.mode);this.publish()
    }else if(a.op==='playlist'){
      this.queue=(a.from==='local'?this.local:a.from==='favorites'?saved:custom?.items??saved).slice()
      if(!this.queue.length)throw Error('歌单里还没有歌')
      await this.play(this.queue[0])
    }else if('bvid' in a){
      const t=[...this.results,...saved,...this.local,...this.playlists.flatMap(x=>x.items),this.current].find(t=>t?.bvid===a.bvid)
      if(!t)throw Error('请先搜索或从歌单挑选')
      if(a.op==='favorite'){
        this.db.favorite(t)
        if(!saved.some(x=>x.bvid===t.bvid))this.collected?.(t,false)
      }else if(a.op==='play'){
        this.queue=(custom?.items??(a.from==='local'?this.local:a.from==='favorites'?saved:this.results)).slice()
        if(!this.queue.some(q=>q.bvid===t.bvid))this.queue=[t]
        await this.play(t)
      }else if(custom){
        const has=custom.items.some(x=>x.bvid===t.bvid)
        if(a.op==='remove')custom.items=custom.items.filter(x=>x.bvid!==t.bvid)
        else if(!has){
          if(custom.items.length>=100)throw Error('歌单已满')
          custom.items.push(t)
        }
        this.db.shelf.save('playlists',this.playlists)
        if(!has&&a.op==='add')this.collected?.(t,true)
      }
    }else if(a.op==='next'||a.op==='prev')await this.advance(a.op==='next'?1:-1)
    else if(a.op==='pause'||a.op==='resume'){
      if(!this.current)throw Error('未选择歌曲')
      if(a.op==='resume'&&['error','ended'].includes(this.status))await this.play(this.current)
      else{
        this.player.control(a.op==='resume'?'play':'pause')
        this.paused=a.op==='pause'
        this.status=this.paused?'paused':'loading'
        this.deadline()
        this.publish()
      }
    }else if(a.op==='stop')await this.close()
    return this.page()
  }
  async close(){
    this.search?.abort();this.request?.abort();clearTimeout(this.timer)
    this.current=this.actual=undefined;this.status='idle';this.paused=this.muted=this.resolving=false
    this.position=this.seconds=this.duration=0;this.line=this.cover=this.hint=''
    this.queue=[];this.lyrics=[]
    this.publish()
    await this.player.close()
  }
}
