import {it,expect,vi} from 'vitest'
import {Music,rank} from '../src/music.ts'
import {Notes} from '../src/notes.ts'
import {Reader} from '../src/reader.ts'
import {parseSongs} from '../src/song-source.ts'
import type {Player,Video} from '../src/player.ts'
import {SongSource} from '../src/song-source.ts'
import {createCanvas} from '@napi-rs/canvas'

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
