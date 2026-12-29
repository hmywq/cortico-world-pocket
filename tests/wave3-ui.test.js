// @vitest-environment jsdom
import {expect,it,vi} from 'vitest'
import {swipe} from '../web/reels.js'
import {readFileSync} from 'node:fs'

it('跨片保留滚轮惯性锁，上下键、点击与拖动各触发一次，释放后不响应',()=>{
 const move=vi.fn(),tap=vi.fn()
 const mount=()=>{
   const box=document.body.appendChild(document.createElement('div'))
   const close=swipe(box,move,tap)
   return {box,close}
 }
 const a=mount()
 const wheel=new WheelEvent('wheel',{deltaY:60,cancelable:true})
 a.box.dispatchEvent(wheel);a.close()
 const b=mount()
 b.box.dispatchEvent(wheel)
 expect(move.mock.calls).toEqual([[1]])
 const key=(repeat=false)=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',repeat}))
 key();key(true)
 const event=(clientY)=>({isPrimary:true,button:0,clientY,pointerId:1,target:b.box})
 b.box.onpointerdown(event(130));b.box.onpointermove(event(80));b.box.onpointerup(event(39))
 b.box.onpointerdown(event(30));b.box.onpointerup(event(32))
 b.close();key()
 expect(move.mock.calls).toEqual([[1],[-1],[1]])
 expect(tap).toHaveBeenCalledOnce()
})
it('仅在 B 站外链播放器的竖屏模式读取手势，重复采样不重放上一划',async()=>{
 const {JSDOM}=await import('jsdom')
 const doc=new JSDOM('<video></video>',{url:'https://player.bilibili.com/player.html?bvid=BV1234567890',runScripts:'outside-only',pretendToBeVisual:true})
 try{
   const w=doc.window,v=w.document.querySelector('video')
   Object.defineProperty(v,'videoWidth',{value:360})
   v.getBoundingClientRect=()=>({x:0,y:0,top:0,left:0,bottom:640,right:360,width:360,height:640})
   v.getVideoPlaybackQuality=()=>({totalVideoFrames:32})
   const read=w.eval(readFileSync('integrations/windows/edge.js','utf8'))
   const sample=()=>read({kind:'media',screen:'reels'})
   expect((await sample()).step).toBe(0)
   w.dispatchEvent(new w.WheelEvent('wheel',{deltaY:30}))
   w.dispatchEvent(new w.WheelEvent('wheel',{deltaY:4}))
   expect((await sample()).step).toBe(1)
   expect((await sample()).step).toBe(0)
   w.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowUp'}))
   expect((await sample()).step).toBe(-1)
 }finally{doc.window.close()}
})
