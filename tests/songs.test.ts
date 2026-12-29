import {it,expect,vi} from 'vitest'
import {Music,rank} from '../src/music.ts'
import {Notes} from '../src/notes.ts'
import {Reader} from '../src/reader.ts'
import {parseLyrics,parseSongs,SongSource} from '../src/song-source.ts'
import type {Player,Video} from '../src/player.ts'
import {createCanvas} from '@napi-rs/canvas'

it('网易云将同一行的多个时间戳展开，按播放顺序计算结束时间',async()=>{
 const lyric='[00:12.34][01:23.45]  重复句  \r\n[00:40.125]中间句\r\n[00:01]第一句'
 const body=Buffer.from(JSON.stringify({code:200,lrc:{lyric}}))
 const source=new SongSource({operation:()=>({get:async()=>({body,status:200}),close(){}})} as never)
 expect(await source.lyrics('ne:42',new AbortController().signal)).toEqual([
   {start:1,end:12.34,line:'第一句'},
   {start:12.34,end:40.125,line:'重复句'},
   {start:40.125,end:83.45,line:'中间句'},
   {start:83.45,end:89.45,line:'重复句'}
 ])
})

it('LRC 忽略间奏、元信息和无效行，只展开正文前的连续时间戳',()=>{
 const text=[
   '[ti:测试]','[ar:测试]','[offset:-100]','[00:00][by:测试]','[00:01]   ','[01:10.00][01:14] \t',
   '无时间戳','[00:xx]无效','[00:60]无效',' [01:02] [0:3.5]  正文 [00:20]  '
 ].join('\n')
 expect(parseLyrics(text)).toEqual([
   {start:3.5,end:62,line:'正文 [00:20]'},
   {start:62,end:68,line:'正文 [00:20]'}
 ])
 expect(parseLyrics('')).toEqual([])
})

it('LRC 即使一行含有超过 500 个时间戳，也只保留 500 句，每句最多 90 字',()=>{
 const stamps=Array.from({length:501},(_,i)=>'['+Math.floor(i/60)+':'+i%60+']').join('')
 const rows=parseLyrics(stamps+'字'.repeat(91))
 expect(rows).toHaveLength(500)
 expect(rows[0]).toEqual({start:0,end:1,line:'字'.repeat(90)})
 expect(rows.at(-1)).toEqual({start:499,end:505,line:'字'.repeat(90)})
})

it('兼容网易云的 image/jpg 响应，同时核验实际图片内容',async()=>{
 const body=createCanvas(4,4).toBuffer('image/jpeg')
 const get=vi.fn(async()=>({body,status:200,headers:{'content-type':'image/jpg'}}))
 const source=new SongSource({operation:()=>({get,close(){}})} as never)
 const item={title:'晨雾',author:'小舟',duration:'3:21',bvid:'ne:42',artwork:'https://p2.music.126.net/cover/12.jpg'}
 expect(await source.cover(item,new AbortController().signal)).toContain('data:image/jpeg;base64,')
})

it('网易云只认单曲歌手，严格筛掉解说、鬼畜与标题冒名',()=>{
 const item={name:'晨雾',id:42,ar:[{name:'小舟'}],dt:201000,al:{picUrl:'https://p1.music.126.net/a.png'}}
 const rows=parseSongs('晨雾 小舟',[item,item,{...item,id:43,name:'晨雾 (原唱 小舟)',ar:[{name:'其他'}]}])
 expect(rows).toMatchObject([{title:'晨雾',author:'小舟',bvid:'ne:42',duration:'3:21'}])
 expect(rank('晨雾 小舟',['解说','鬼畜','二创','盘点','教学'].map(title=>({bvid:'BV1234567890',title:'晨雾 '+title,author:'小舟',duration:'3:00'})))).toEqual([])
})
it('保存旧收藏与多歌单，切歌使用一次结束信号，顺序停止、列表和单曲循环',async()=>{
 const db=new Notes(':memory:'),r=new Reader()
 const a={bvid:'BV1234567890',title:'春',author:'山',duration:'03:00'},b={...a,bvid:'BV1234567891',title:'秋'}
 let v:Video|null=null,pulse=()=>{}
 const player:Player={listen(fn){pulse=fn},open:vi.fn(async bvid=>{v={bvid,page:1}}),control(){},state:()=>v,close:async()=>{v=null},frame:vi.fn()}
 const song=new Music(player,r,db,vi.fn(),vi.fn())
 vi.spyOn(r,'lyrics').mockResolvedValue([])
 const end=async()=>{v!.media={ended:true,seconds:180,paused:true,duration:180} as never;pulse();pulse();await new Promise(res=>setImmediate(res))}
 try{
   db.favorite(a);db.favorite(b)
   await song.run({op:'create',name:'四季'})
   for(const t of [a,b])await song.run({op:'add',list:'四季',bvid:t.bvid})
   await song.run({op:'playlist',list:'四季'})
   expect(v!.bvid).toBe(a.bvid)
   await end();expect(v!.bvid).toBe(b.bvid)
   await end();expect(song.state().status).toBe('ended')
   for(const mode of ['loop','one','shuffle']){
     await song.run({op:'mode',mode});await song.run({op:'playlist',list:'四季'});await end()
     expect(v!.bvid).toBe(mode==='one'?a.bvid:b.bvid)
     if(mode==='loop'){await end();expect(v!.bvid).toBe(a.bvid)}
   }
   await song.run({op:'remove',list:'四季',bvid:a.bvid})
   expect(db.favorites()).toHaveLength(2)
   expect(song.page().playlists[0].items).toEqual([b])
   expect(db.rev).toBe(0)
 }finally{await song.close();db.close()}
})

it('限制曲只接受匹配的作者与时长，访客验证时不冒充已播放，原收藏可继续用',async()=>{
 const db=new Notes(':memory:'),r=new Reader()
 const t={title:'晨雾',author:'小舟',duration:'3:21',bvid:'ne:42',restricted:true}
 vi.spyOn(r.songs,'search').mockResolvedValue([t])
 const candidates=vi.spyOn(r,'musicVideos').mockResolvedValue([
   {...t,bvid:'BV1234567890',title:'小舟 晨雾 官方 MV',author:'无关',duration:'10:15'},
   {...t,bvid:'BV1234567891',title:'晨雾',author:'小舟_'}
 ])
 vi.spyOn(r,'lyrics').mockResolvedValue([])
 const open=vi.fn(),heard=vi.fn()
 const music=new Music({open,close:async()=>{},state:()=>null,frame:vi.fn(),control:vi.fn()},r,db,vi.fn(),heard)
 try{
   await music.run({op:'search',q:'小舟 晨雾'})
   expect(candidates).not.toHaveBeenCalled()
   await music.run({op:'favorite',bvid:t.bvid})
   expect(db.favorites()[0].restricted).toBe(true)
   await music.run({op:'play',bvid:t.bvid})
   expect(open).toHaveBeenCalledWith('BV1234567891',1)
   candidates.mockRejectedValue(Error('需要验证'))
   await music.run({op:'play',bvid:t.bvid})
   expect(music.state().status).toBe('error')
   expect(heard).not.toHaveBeenCalled()
 }finally{await music.close();db.close()}
})
