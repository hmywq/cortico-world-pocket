import {it,expect,vi} from 'vitest'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import type {WorldHost} from 'cortico/core/types.ts'
import {PocketWorld} from '../src/index.ts'
import {QqStage} from '../src/qq.ts'

async function lab(){
 const dir=mkdtempSync('.sandbox-qq-')
 const pack=join(dir,'figures','gemini-pet-pocket')
 mkdirSync(pack,{recursive:true})
 const marker=join(pack,'pocket-state.json')
 writeFileSync(marker,'{}')
 const w=new PocketWorld({dataDir:dir,botDir:dir,cfg:{enabled:true,consoleUrl:''}})
 const pushEvent=vi.fn(),events:Record<string,unknown>[]=[]
 await w.start({pushEvent,pushDeferred:pushEvent} as unknown as WorldHost)
 w.subscribe(e=>events.push(e))
 const tap=w.outputTap()
 const phase=(...running:string[])=>w.onRunPhase({state:'tools',enteredAt:'now',running})
 const call=(name:string,text:string,to='group:12345678')=>tap.onEvent({type:'response.output_item.done',
   item:{type:'function_call',status:'completed',name,arguments:JSON.stringify({text,to})}} as never)
 const stop=async()=>{await w.stop();rmSync(dir,{recursive:true})}
 return {dir,w,marker,events,pushEvent,tap,call,phase,stop}
}
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve))
it('小窗无法打开或退出时，演出异常不能传出到宿主',()=>{
 vi.useFakeTimers()
 try{
   const sink=vi.fn(()=>{throw Error('window unavailable')})
   const stage=new QqStage(sink)
   stage.start('qq_send')
   expect(sink).not.toHaveBeenCalled()
   expect(()=>vi.advanceTimersByTime(0)).not.toThrow()
   expect(sink).toHaveBeenCalledOnce()
   expect(()=>vi.advanceTimersByTime(12001)).not.toThrow()
   expect(stage.state()).toBeUndefined()
 }finally{vi.useRealTimers()}
})
it('非提前执行的调用可跨模型轮末，下一轮不能沿用没有执行的预览',async()=>{
 const {tap,events,phase,call,stop}=await lab()
 try{
   call('qq_send','星星亮了。');tap.onRoundEnd?.()
   phase('qq_send');await flush()
   expect(events[0]).toMatchObject({show:{text:'星星亮了。'}})
   phase();call('qq_send','上轮未发的草稿')
   tap.onEvent({type:'response.created'} as never)
   phase('qq_send');await flush()
   expect(JSON.stringify(events)).not.toContain('上轮未发的草稿')
 }finally{await stop()}
})
it('QQ 开始时只入队，先开始后参数仍然配对，不改信号或模型前缀，结束不冒充送达',async()=>{
 const {dir,w,marker,events,pushEvent,call,phase,stop}=await lab()
 try{
   const before=JSON.stringify(w.tools()),files=readdirSync(dir,{recursive:true})
   expect((await w.panel('state') as {apps:{id:string}[]}).apps.some(a=>a.id==='qq')).toBe(false)
   expect(phase('qq_send')).toBeUndefined()
   call('qq_send','一起喝茶吗？ @小天 13812345678 https://example.com [表情包:sticker-123456789abcdef0.webp]')
   expect(events).toHaveLength(0)
   await flush()
   expect(events[0]).toMatchObject({type:'qq',show:{kind:'发送消息',target:'群聊',sticker:'sticker-123456789abcdef0.webp',done:false}})
   expect(JSON.stringify(events)).toContain('一起喝茶吗')
   phase('qq_send');phase()
   await flush()
   expect(events).toHaveLength(2)
   expect(events[1]).toMatchObject({show:{done:true}})
   expect(JSON.stringify(events)).not.toMatch(/group:|138123|小天|example|送达|已发送|receipt/)
   expect(pushEvent).not.toHaveBeenCalled()
   expect(JSON.stringify(w.tools())).toBe(before)
   expect(readFileSync(marker,'utf8')).toBe('{}')
   expect(readdirSync(dir,{recursive:true})).toEqual(files)
 }finally{await stop()}
})
it('私聊、敏感内容、非 QQ、无参数、过期与取消都不泄露或串话',async()=>{
 const {w,tap,events,call,phase,stop}=await lab()
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout','Date']})
 try{
   call('qq_send','不要展示','private:12345678');phase('qq_send');await flush()
   expect(events[0]).toMatchObject({show:{target:'私聊'}})
   phase();call('qq_send','验证码 ABCXYZ');phase('qq_send');await flush()
   expect(JSON.stringify(events)).not.toMatch(/不要展示|12345678|ABCXYZ/)
   phase();call('qq_send','保密的文字');tap.onAbort?.('aborted')
   phase('qq_send');await flush()
   expect(JSON.stringify(events)).not.toContain('保密的文字')
   vi.advanceTimersByTime(15000)
   expect((await w.panel('state') as {qq?:unknown}).qq).toBeUndefined()
   phase();phase('other_tool');await flush()
   expect(events.at(-1)).toMatchObject({type:'qq',show:null})
 }finally{vi.useRealTimers();await stop()}
})
it.each(['qq_poke','qq_qzone','qq_inbox','qq_sticker','qq_sticker_stats','qq_sticker_tag'])('仅有 %s 阶段也演出，关机取消待播',async name=>{
 const {w,events,phase,stop}=await lab()
 try{
   phase(name);await flush()
   expect(events).toHaveLength(1)
   expect(events[0]).toMatchObject({type:'qq',show:{done:false}})
   phase();await w.stop();await flush()
   expect(events.filter(e=>e.type==='qq'&&e.show)).toHaveLength(1)
 }finally{await stop()}
})
