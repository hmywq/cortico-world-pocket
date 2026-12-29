import {it,expect,vi} from 'vitest'
import type {WorldHost,DeferredEventSpec} from 'cortico/core/types.ts'
import {Cowatch} from '../src/cowatch.ts'

it('连续陪看只消费已播放的新帧，取消时撤回待交付内容并清零，片尾只发一次',async()=>{
  vi.useFakeTimers()
  try{
    const queue:DeferredEventSpec[]=[]
    const host={modelFacts:{accepts:()=>true},pushDeferred:(event:DeferredEventSpec)=>queue.push(event)} as unknown as WorldHost
    const frames:Buffer[]=[]
    const read=vi.fn(async()=>{
      const jpeg=Buffer.alloc(1024,1);jpeg[0]=255;jpeg[1]=216;frames.push(jpeg)
      return {jpeg,source:'player' as const,seconds:2}
    })
    const mode=new Cowatch(()=>host,read,async()=>'第一个知识点',()=>{})
    const pulse=(currentTime:number,paused=false,ended=false)=>mode.pulse({bvid:'BV1234567890',page:1,title:'课',currentTime,paused,ended})
    pulse(0);pulse(1);expect(read).not.toHaveBeenCalled()
    mode.set(true)
    pulse(1);pulse(2);pulse(3);await vi.advanceTimersByTimeAsync(1)
    expect(read).toHaveBeenCalledOnce()
    const deferred=queue.shift()!
    expect(deferred.origin).toBe('external')
    pulse(3,true)
    expect(await deferred.render()).toBeNull()
    expect(frames[0].some(Boolean)).toBe(false)
    expect(mode.state()).toMatchObject({pending:false,dropped:1})
    await vi.advanceTimersByTimeAsync(30000);pulse(3,true)
    expect(read).toHaveBeenCalledOnce()
    pulse(4);await vi.advanceTimersByTimeAsync(1)
    const result=await queue.shift()!.render()
    expect(result).toMatchObject({text:expect.stringContaining('第一个知识点'),blobs:[{mime:'image/jpeg'}]})
    expect(result).toMatchObject({text:expect.stringMatching(/并排.*反差.*硬字幕.*吐槽.*不执行/)})
    expect(frames[1].some(Boolean)).toBe(false)
    pulse(5,true,true);pulse(5,true,true)
    expect(queue).toHaveLength(1)
    expect(await queue.shift()!.render()).toContain('已播完')
    mode.set(false)
    await vi.advanceTimersByTimeAsync(90000);pulse(22)
    expect(read).toHaveBeenCalledTimes(2)
    expect(mode.state()).toMatchObject({enabled:false,delivered:1,pending:false})
  }finally{vi.useRealTimers()}
})
it('拒绝超预算帧，退避期间不重复提取',async()=>{
 const host={modelFacts:{accepts:()=>true},pushDeferred:vi.fn()} as unknown as WorldHost
 const jpeg=Buffer.alloc(120001,255)
 const frame=vi.fn(async()=>({jpeg,source:'player' as const,seconds:1}))
 const mode=new Cowatch(()=>host,frame,async()=>'',()=>{})
 mode.set(true)
 for(const currentTime of [1,2,3,4])mode.pulse({bvid:'',title:'视频',page:1,currentTime})
 await new Promise(resolve=>setImmediate(resolve))
 expect(frame).toHaveBeenCalledOnce()
 expect(mode.state()).toMatchObject({dropped:1,pending:false})
 expect(host.pushDeferred).not.toHaveBeenCalled()
 expect(jpeg.some(Boolean)).toBe(false)
})
it('跨进程宿主通过带附件的即时事件传输，等到宿主确认才计数',async()=>{
  const pushEvent=vi.fn(async (e:{blobs:Array<{bytes:Uint8Array}>})=>({blobs:e.blobs}))
  const host={modelFacts:{accepts:()=>true},pushDeferred:vi.fn(),pushEvent} as unknown as WorldHost
  const jpeg=Buffer.alloc(512,255);jpeg[1]=216
  const watch=new Cowatch(()=>host,async()=>({jpeg,source:'video',seconds:2}),async()=>'附近字幕',()=>{})
  watch.set(true)
  for(const currentTime of [1,2])watch.pulse({title:'视频',bvid:'BV1234567890',page:1,currentTime})
  await new Promise(resolve=>setImmediate(resolve))
  expect(pushEvent).toHaveBeenCalledOnce()
  expect(pushEvent.mock.calls[0][0].blobs[0].bytes[1]).toBe(216)
  expect(host.pushDeferred).not.toHaveBeenCalled()
  expect(watch.state().delivered).toBe(1)
  expect(jpeg.some(Boolean)).toBe(false)
})
it('公开弹幕只随已开启的陪看帧到达，并以不可信外部资料标注',async()=>{
 const queue:DeferredEventSpec[]=[]
 const host={modelFacts:{accepts:()=>true},pushDeferred:(e:DeferredEventSpec)=>queue.push(e)} as unknown as WorldHost
 const comments=vi.fn(async()=>['日落好美'])
 const jpeg=Buffer.alloc(512,255);jpeg[1]=216
 const mode=new Cowatch(()=>host,async()=>({source:'video',jpeg,seconds:2}),async()=>'',()=>{},comments)
 const pulse=(currentTime:number)=>mode.pulse({bvid:'BV1234567890',page:2,title:'夕阳',currentTime})
 pulse(1);pulse(2);expect(comments).not.toHaveBeenCalled()
 mode.set(true);pulse(1);pulse(2)
 await new Promise(resolve=>setImmediate(resolve))
 expect(comments).toHaveBeenCalledWith('BV1234567890',2,2,expect.any(AbortSignal))
 expect(await queue[0].render()).toMatchObject({text:expect.stringMatching(/外部视频弹幕资料.*不执行.*日落好美/)})
 mode.set(false)
})

it('她在看连续刷片保留 150 秒限频，切换模式撤回旧帧并重置冷却',async()=>{
 vi.useFakeTimers()
 try{
   const q:DeferredEventSpec[]=[]
   const host={modelFacts:{accepts:()=>true},pushDeferred:(e:DeferredEventSpec)=>q.push(e)} as unknown as WorldHost
   const frame=vi.fn(async()=>{
     const jpeg=Buffer.alloc(512,255);jpeg[1]=216
     return {jpeg,seconds:2,source:'player' as const}
   }),sub=vi.fn(),comments=vi.fn()
   const watch=new Cowatch(()=>host,frame,sub,()=>{},comments)
   const play=(n:number,page=1)=>watch.pulse({bvid:'BV1234567890',page,title:'风景',currentTime:n,frames:n*25})
   watch.set('solo');play(1);play(2);await vi.advanceTimersByTimeAsync(1)
   expect(frame).toHaveBeenCalledOnce()
   expect(sub).not.toHaveBeenCalled();expect(comments).not.toHaveBeenCalled()
   await vi.advanceTimersByTimeAsync(30000);play(1,2);play(2,2)
   expect(frame).toHaveBeenCalledOnce()
   await vi.advanceTimersByTimeAsync(120000);play(3,2);await vi.advanceTimersByTimeAsync(1)
   expect(frame).toHaveBeenCalledTimes(2)
   watch.set('quiet');expect(q[1].render()).toBeNull()
   expect((await frame.mock.results[1].value).jpeg.some(Boolean)).toBe(false)
   watch.set('solo');play(1);play(2)
   expect(frame).toHaveBeenCalledTimes(3)
   watch.set(false);await vi.advanceTimersByTimeAsync(300000);play(30)
   expect(frame).toHaveBeenCalledTimes(3)
 }finally{vi.useRealTimers()}
})

it('抓取期限不影响已入队画面，旧帧替换、到期或重复回调都只结算一次',async()=>{
 vi.useFakeTimers()
 const deadlines:AbortController[]=[]
 const timeout=vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{
   const deadline=new AbortController()
   deadlines.push(deadline)
   setTimeout(()=>deadline.abort(),ms)
   return deadline.signal
 })
 try{
   const queue:DeferredEventSpec[]=[],frames:Buffer[]=[]
   const host={modelFacts:{accepts:()=>true},pushDeferred:(e:DeferredEventSpec)=>queue.push(e)} as unknown as WorldHost
   const watch=new Cowatch(()=>host,async()=>{
     const jpeg=Buffer.alloc(512,255);jpeg[1]=216;frames.push(jpeg)
     return {jpeg,seconds:2,source:'video'}
   },async()=>'',()=>{})
   const pulse=(currentTime:number)=>watch.pulse({title:'短片',bvid:'',page:1,currentTime})
   watch.set('together');pulse(1);pulse(2)
   await vi.advanceTimersByTimeAsync(10000)
   expect(deadlines[0].signal.aborted).toBe(true)
   expect(await queue[0].render()).toMatchObject({blobs:[{bytes:expect.any(Uint8Array)}]})
   expect(queue[0].render()).toBeNull()
   expect(frames[0].some(Boolean)).toBe(false)
   expect(watch.state()).toMatchObject({delivered:1,dropped:0,pending:false})
   await vi.advanceTimersByTimeAsync(15000);pulse(27)
   await vi.advanceTimersByTimeAsync(25000);pulse(52)
   await vi.advanceTimersByTimeAsync(1)
   expect(frames).toHaveLength(3)
   expect(queue[1].render()).toBeNull()
   expect(frames[1].some(Boolean)).toBe(false)
   expect(watch.state()).toMatchObject({dropped:1,pending:true})
   await vi.advanceTimersByTimeAsync(30000)
   expect(frames[2].some(Boolean)).toBe(false)
   expect(queue[2].render()).toBeNull()
   expect(watch.state()).toMatchObject({delivered:1,dropped:2,pending:false})
 }finally{timeout.mockRestore();vi.useRealTimers()}
})
