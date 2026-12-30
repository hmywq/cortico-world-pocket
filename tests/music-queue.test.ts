import {afterEach,expect,it,vi} from 'vitest'
import {Music} from '../src/music.ts'
import {Notes} from '../src/notes.ts'
import {Reader} from '../src/reader.ts'
import type {Player,Video} from '../src/player.ts'
import type {Library} from '../src/library.ts'
import {Rhythm} from '../src/rhythm.ts'
import type {PocketSession} from '../src/session.ts'
import {execute} from '../src/commands.ts'
import {ReadError} from '../src/surf/network.ts'

const songs=['晨雾','星光','月色'].map((title,i)=>({title,author:'小舟',duration:'3:00',bvid:'ne:'+(i+1)}))
const local=songs.map((t,i)=>({title:t.author+' - '+t.title,id:String(i).repeat(24),type:'local' as const}))
const clean:Array<()=>Promise<void>>=[]
afterEach(async()=>{
 while(clean.length)await clean.pop()!()
 vi.useRealTimers()
 vi.restoreAllMocks()
})
function setup(){
 const db=new Notes(':memory:'),reader=new Reader()
 const lyrics=vi.spyOn(reader.songs,'lyrics').mockResolvedValue([])
 const search=vi.spyOn(reader.songs,'search').mockResolvedValue([])
 let video:Video|null=null,pulse=()=>{}
 const player:Player={
   open:vi.fn(async bvid=>{video={bvid,page:1}}),listen(fn){pulse=fn},state:()=>video,
   control:vi.fn(),frame:vi.fn(),close:async()=>{video=null}
 }
 const audio={scan:async()=>local} as unknown as Library
 const music=new Music(player,reader,db,vi.fn(),vi.fn(),audio)
 clean.push(async()=>{await music.close();db.close()})
 const progress=async(seconds:number,ended=false)=>{
   video!.media={seconds,ended,paused:ended,duration:180} as Video['media']
   pulse()
   await new Promise(resolve=>setImmediate(resolve))
 }
 return {music,db,reader,player,lyrics,search,progress}
}

it('单曲循环在原收藏清空、改选空歌单后仍重播当前曲目',async()=>{
 const {music,db,player,progress}=setup()
 db.favorite(songs[0])
 await music.run({op:'mode',mode:'one'})
 await music.run({op:'playlist'})
 await music.run({op:'favorite',bvid:songs[0].bvid})
 await expect(music.run({op:'playlist'})).rejects.toThrow('歌单里还没有歌')
 db.favorite(songs[1])
 await progress(180,true)
 expect(player.open).toHaveBeenCalledTimes(2)
 expect(music.state()).toMatchObject({status:'loading',track:songs[0]})
})

it('随机播放未选曲时能直接抽到收藏末曲',async()=>{
 const {music,db}=setup()
 for(const t of songs)db.favorite(t)
 await music.run({op:'mode',mode:'shuffle'})
 vi.spyOn(Math,'random').mockReturnValue(0.999)
 expect((await music.run({op:'next'})).track).toEqual(db.favorites().at(-1))
})

it('本地与离线收藏搜索跳过纯标点，保留混合查询的有效词',async()=>{
 const {music,db,reader,search}=setup()
 db.favorite(songs[0])
 for(const q of ['---','《》'])expect((await music.run({op:'search',q,source:'local'})).results).toEqual([])
 expect((await music.run({op:'search',q:'小舟 --- 《星光》',source:'local'})).results).toMatchObject([{title:'星光'}])
 search.mockRejectedValue(Error('离线'))
 vi.spyOn(reader,'musicVideos').mockRejectedValue(Error('离线'))
 expect((await music.run({op:'search',q:'...'})).results).toEqual([])
})

it('歌词在两句交界瞬间换句，末句包含终点',async()=>{
 const {music,db,lyrics,progress}=setup()
 lyrics.mockResolvedValue([{start:1,end:2.5,line:'第一句'},{start:2.5,end:4,line:'末句'}])
 db.favorite(songs[0])
 await music.run({op:'playlist'})
 for(const [seconds,line] of [[2.49,'第一句'],[2.5,'末句'],[4,'末句'],[4.01,'']] as const){
   await progress(seconds)
   expect(music.state().line).toBe(line)
 }
})

it('本地整列按扫描顺序连播，旧版默认收藏与指定歌单仍可用',async()=>{
 const {music,db,progress}=setup()
 db.favorite(songs[2])
 const page=await music.run({op:'playlist',from:'local'})
 expect(page.track).toEqual(page.local[0])
 await progress(180,true)
 expect(music.state().track).toEqual(page.local[1])
 await music.run({op:'create',name:'夜读'})
 await music.run({op:'add',list:'夜读',bvid:songs[2].bvid})
 db.favorite(songs[1])
 for(const args of [{},{from:'favorites'}])expect((await music.run({op:'playlist',...args})).track).toEqual(songs[1])
 for(const args of [{},{from:'playlist'}])expect((await music.run({op:'playlist',list:'夜读',...args})).track).toEqual(songs[2])
})

it('整列播放本地音乐时回执跟随曲库，录屏保护隐藏本地曲目',async()=>{
 const {music,db}=setup()
 db.favorite(songs[0])
 const cfg={hidePrivate:false}
 const session={
   life:new AbortController(),ctx:{cfg},store:db,music,apps:{builtin:()=>true},
   phone:{state:()=>({mode:'idle',app:'music'})},present:vi.fn(),send:vi.fn()
 } as unknown as PocketSession
 const play=()=>execute(session,'read',{kind:'song',do:'playlist',from:'local'})
 expect((await play()).data).toMatchObject({source:'本地',items:local.map(f=>({bvid:'local:'+f.id}))})
 cfg.hidePrivate=true
 expect((await play()).data.items).toEqual([])
})

it('访客限制、网络超时和无匹配结果分别提示，查询来源保留在页面',async()=>{
 const {music,reader}=setup()
 const request={op:'search',q:'晴天',source:'bili'}
 const query=vi.spyOn(reader,'musicVideos')
 query.mockRejectedValueOnce(new ReadError('timeout','超时'))
 expect(await music.run(request)).toMatchObject({searchSource:'bili',hint:expect.stringContaining('超时')})
 query.mockRejectedValueOnce(new ReadError('access_denied','访客受限'))
 expect((await music.run(request)).hint).toContain('受限')
 query.mockResolvedValueOnce([])
 expect((await music.run(request)).hint).toContain('未找到')
})

it.each(['playlist','favorites','local','results'])('自主听歌从 %s 开播后顺着原队列切歌',async from=>{
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout','setInterval','clearInterval','Date']})
 const {music,db,progress,search}=setup()
 const page=await music.run({op:'list'})
 if(from==='playlist'||from==='favorites'){
   db.favorite(songs[1]);db.favorite(songs[0])
 }
 if(from==='playlist'){
   await music.run({op:'create',name:'夜读'})
   for(const {bvid} of songs.slice(0,2))await music.run({op:'add',list:'夜读',bvid})
 }
 if(from==='results'){
   db.shelf.save('visit_index',2)
   search.mockResolvedValue(songs)
 }
 const state=()=>null,run=vi.spyOn(music,'run'),close=vi.fn()
 const rhythm=new Rhythm({
   life:new AbortController(),ctx:{cfg:{}},store:db,music,desktop:{},apps:{has:()=>true},
   games:{state},qq:{state},player:{state},arcade:{finishStroll:vi.fn()},together:{state:()=>({enabled:false})},
   phone:{state:()=>({phase:'rest',mode:'idle',app:'music'}),close},present:vi.fn()
 } as unknown as PocketSession)
 try{
   rhythm.state({enabled:true,qq:false,cinema:false,music:true,discover:from==='results',start:0,end:0})
   rhythm.interests.panel({op:'pin',kind:'music',label:'小舟'})
   expect(rhythm.tick(Date.now()+720000)).toBe('music')
   await new Promise(resolve=>setImmediate(resolve))
   const [first,second]=from==='local'?page.local:songs
   expect(run).toHaveBeenLastCalledWith({op:'play',bvid:first.bvid,from,...(from==='playlist'?{list:'夜读'}:{})},expect.any(AbortSignal))
   expect(music.state().track).toEqual(first)
   await progress(1)
   await vi.advanceTimersByTimeAsync(31000)
   expect(close).not.toHaveBeenCalled()
   await progress(180,true)
   expect(music.state().track).toEqual(second)
   rhythm.state({quiet:true})
   expect(close).toHaveBeenCalledOnce()
 }finally{rhythm.stop()}
})
