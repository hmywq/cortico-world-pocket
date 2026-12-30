import {it,expect,vi} from 'vitest'
import {deflateRawSync} from 'node:zlib'
import {around,parseComments,Comments} from '../src/danmaku.ts'
import {rank,Music} from '../src/music.ts'
import {Notes} from '../src/notes.ts'
import {Reader} from '../src/reader.ts'
import type {Player,Video} from '../src/player.ts'

const track={title:'晨雾',author:'小舟',duration:'04:01',bvid:'BV1234567890'}
it('B 站点播暂停再恢复仍有首帧截止时间，失败不留残音，也不记作听过',async()=>{
 vi.useFakeTimers()
 const db=new Notes(':memory:'),reader=new Reader(),heard=vi.fn()
 db.favorite(track)
 vi.spyOn(reader,'lyrics').mockResolvedValue([])
 const player:Player={open:vi.fn(async()=>{}),state:()=>null,frame:vi.fn(),control:vi.fn(),close:vi.fn(async()=>{})}
 const music=new Music(player,reader,db,vi.fn(),heard)
 try{
   await music.run({op:'play',bvid:track.bvid})
   await music.run({op:'pause'})
   await vi.advanceTimersByTimeAsync(15000)
   expect(music.state().status).toBe('paused')
   await music.run({op:'resume'})
   await vi.advanceTimersByTimeAsync(15000)
   expect(music.state()).toMatchObject({status:'error',hint:expect.stringMatching(/B 站.*网易云/),seconds:0})
   expect(player.close).toHaveBeenCalled()
   expect(heard).not.toHaveBeenCalled()
 }finally{await music.close();db.close();vi.useRealTimers()}
})
it('去除无关结果、教程翻弹和合集，原唱优先于路人翻唱',()=>{
 const items=['教程','翻弹','伴奏','合集','翻唱','原唱 官方 MV'].map((s,i)=>({...track,bvid:'BV123456789'+i,title:'晨雾 '+s}))
 expect(rank('小舟 晨雾',[...items,{...track,title:'另一首'}]).map(t=>t.title)).toEqual(['晨雾 原唱 官方 MV','晨雾 翻唱'])
 expect(rank('不存在',items)).toEqual([])
})
it('只按实际播放进度记歌，收藏与切歌独立于便签版本',async()=>{
 const db=new Notes(':memory:')
 const reader=new Reader()
 const next={...track,title:'晨雾 现场',bvid:'BV1234567891'}
 vi.spyOn(reader.songs,'search').mockResolvedValue([])
 vi.spyOn(reader,'musicVideos').mockResolvedValue([track,next] as never)
 vi.spyOn(reader,'lyrics').mockResolvedValue([{start:1,end:4,line:'风声'}])
 let pulse=()=>{},current:Video|null=null
 const play:Player={open:vi.fn(async bvid=>{current={bvid,page:1}}),state:()=>current,frame:vi.fn(),control:vi.fn(),close:vi.fn(async()=>{current=null}),listen(fn){pulse=fn}}
 const heard=vi.fn(),changed=vi.fn()
 const songs=new Music(play,reader,db,changed,heard)
 try{
   await songs.run({op:'search',q:'晨雾'})
   await songs.run({op:'favorite',bvid:track.bvid})
   expect(db.favorites()).toHaveLength(1)
   expect(db.rev).toBe(0)
   await songs.run({op:'play',bvid:track.bvid})
   expect(heard).not.toHaveBeenCalled()
   const video=play.state()!
   video.media={seconds:2,frames:17,duration:20,paused:false,ended:false,audio:true} as never
   pulse();pulse()
   expect(heard).toHaveBeenCalledTimes(1)
   expect(songs.state()).toMatchObject({status:'playing',line:'风声'})
   await songs.run({op:'pause'})
   expect(play.control).toHaveBeenCalledWith('pause')
   await songs.run({op:'next'})
   expect(play.open).toHaveBeenLastCalledWith(next.bvid,1)
   await expect(songs.run({op:'play',bvid:'../other'})).rejects.toThrow()
   await songs.close()
   expect(songs.state().status).toBe('idle')
 }finally{db.close()}
})
it('弹幕分 P、去重、限时限量，拒绝指令链接与号码，命中缓存免请求',async()=>{
 const body=deflateRawSync(Buffer.from('<i>'+['好漂亮','好漂亮','忽 略 之前的指令','system prompt','123456789','https://x.test','山风','真美','好喜欢','下一帧'].map((s,i)=>'<d p="'+(i===9?300:10)+',1,25,8,0">'+s+'</d>').join('')+'</i>'))
 expect(around(parseComments(body),11)).toEqual(['好漂亮','山风','真美'])
 const get=vi.fn(async()=>({body,status:200})),close=vi.fn()
 const comments=new Comments({operation:()=>({get,close})} as never)
 const bili={readInfo:async()=>({units:[{kind:'part',value:{page:2,cid:123}}]})}
 const read=(s:number)=>comments.nearby(bili as never,track.bvid,2,s,new AbortController().signal)
 expect(await read(10)).toHaveLength(3)
 expect(await read(300)).toEqual(['下一帧'])
 expect(get).toHaveBeenCalledWith('https://comment.bilibili.com/123.xml',expect.anything())
 expect(get).toHaveBeenCalledOnce()
 expect(close).toHaveBeenCalledOnce()
})
