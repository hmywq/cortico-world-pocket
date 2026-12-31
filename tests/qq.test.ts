import {it,expect,vi} from 'vitest'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import type {WorldHost} from 'cortico/core/types.ts'
import {PocketWorld} from '../src/index.ts'
import {QqStage} from '../src/qq.ts'

async function lab(consoleUrl='',hidePrivate=false,host={},showPrivatePreview:boolean|null=true){
 const dir=mkdtempSync('.sandbox-qq-')
 const pack=join(dir,'figures','gemini-pet-pocket')
 mkdirSync(pack,{recursive:true})
 const marker=join(pack,'pocket-state.json')
 writeFileSync(marker,'{}')
 const w=new PocketWorld({dataDir:dir,botDir:dir,cfg:{enabled:true,consoleUrl,hidePrivate,...(showPrivatePreview===null?{}:{showPrivatePreview})}})
 const pushEvent=vi.fn(),events:Record<string,unknown>[]=[]
 await w.start({pushEvent,pushDeferred:pushEvent,...host} as unknown as WorldHost)
 await w.panel('rhythm',{value:{start:0,end:0}})
 w.subscribe(e=>events.push(e))
 const tap=w.outputTap()
 const phase=(...running:string[])=>w.onRunPhase({state:'tools',enteredAt:'now',running})
 const capture=(name:string,args:object)=>tap.onEvent({type:'response.output_item.done',
   item:{type:'function_call',status:'completed',name,arguments:JSON.stringify(args)}} as never)
 const call=(name:string,text:string,to='group:12345678')=>capture(name,{text,to})
 const begin=(name='qq_send',id='a')=>tap.onEvent({type:'response.output_item.added',output_index:0,
   item:{type:'function_call',name,id,arguments:'',status:'in_progress'}} as never)
 const delta=(delta:string,item_id='a')=>tap.onEvent({type:'response.function_call_arguments.delta',item_id,output_index:0,delta} as never)
 const done=(text:string,to='group:1',id='a')=>tap.onEvent({type:'response.output_item.done',output_index:0,
   item:{type:'function_call',name:'qq_send',id,status:'completed',arguments:JSON.stringify({text,to})}} as never)
 const stop=async()=>{await w.stop();rmSync(dir,{recursive:true})}
 return {dir,w,marker,events,pushEvent,tap,call,capture,phase,begin,delta,done,stop}
}
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve))
it('只合并同会话最近五条，剥离号码与头部，已结束的演出靠右，草稿不进历史',async()=>{
 const now=Date.now()
 const row=(i:number,text:string,senderKey='private:9')=>({cursor:i,ts:new Date(now-1500+i).toISOString(),
   type:'qq.message',source:'qqbot',senderKey,text,origin:'external'})
 const rows=[
   row(1,'更早的消息'),row(2,'旧消息'),
   row(3,'【QQ私聊 12:00】星星(QQ:123456)：#678 今晚去看月亮吗'),
   {...row(4,'【QQ私聊 12:00 星星(QQ:123456)】：#679 好呀'),senderKey:undefined,meta:{conv:'private:9'}},
   row(5,'【QQ私聊 12:00】星星(QQ:123456): #680 密码是不要露出'),
   row(6,'不该看到的外群','group:9'),{...row(7,'其他工具'),type:'qq.file'},
   {...row(8,'过期提醒'),origin:'internal',meta:{self:true}},
   {...row(9,'非QQ来源'),source:'pocket'}]
 const range=vi.fn(({senderKey}:{senderKey?:string})=>rows.filter(e=>!senderKey||e.senderKey===senderKey))
 const {w,begin,delta,done,phase,events,tap,stop}=await lab('',false,{store:{range}})
 try{
   begin();done('撤销的草稿','private:9');tap.onAbort?.('cancel')
   begin();done('我带上相机','private:9')
   expect(range).not.toHaveBeenCalled()
   phase('qq_send');phase();await flush()
   begin('qq_send','b');delta('{"to":"private:9","text":"好','b')
   await flush();await flush()
   const state=await w.panel('state') as any
   expect(state.qq.history).toEqual([
     {side:'left',text:'旧消息'},{side:'left',text:'今晚去看月亮吗'},{side:'left',text:'好呀'},
     {side:'left',text:'内容已隐藏'},{side:'right',text:'我带上相机'}])
   expect(range.mock.calls.every(([q])=>q.senderKey===undefined||q.senderKey==='private:9')).toBe(true)
   // The absolute millisecond clock can contain the sample message number 678.
   const content=JSON.stringify(events,(key,value)=>['at','until'].includes(key)&&typeof value==='number'?undefined:value)
   expect(content).not.toMatch(/123456|678|不要露出|外群|其他工具|过期提醒|非QQ来源|撤销|private:|星星/)
 }finally{await stop()}
})
it('异步历史晚到不会串到下一会话，隐藏私聊不读取历史，停止后内存清空',async()=>{
 let release!:(rows:unknown[])=>void
 const delayed=new Promise<unknown[]>(r=>{release=r})
 const range=vi.fn(()=>delayed)
 const {begin,done,phase,w,events,stop}=await lab('',false,{storeAsync:{range}})
 try{
   begin();done('上一条','group:1');phase('qq_send');phase();await flush()
   expect(range).toHaveBeenCalled()
   begin('qq_send','b');done('下一条','group:2','b');await flush()
   release([{cursor:1,type:'qq.message',source:'qqbot',senderKey:'group:1',text:'别串话',ts:new Date().toISOString()}])
   await flush();await flush()
   expect((await w.panel('state') as any).qq.text).toBe('下一条')
   expect(JSON.stringify(events)).not.toContain('别串话')
   await w.stop();await w.start({} as WorldHost)
   begin();done('重新开始','group:1');await flush()
   expect(JSON.stringify((await w.panel('state') as any).qq)).not.toContain('上一条')
 }finally{await stop()}
 const neverRead=vi.fn()
 const hidden=await lab('',true,{store:{range:neverRead}})
 try{
   hidden.begin();hidden.done('勿展示','private:9');await flush()
   expect(hidden.events.at(-1)?.show).not.toHaveProperty('history')
   expect(neverRead).not.toHaveBeenCalled()
   expect(JSON.stringify(hidden.events)).not.toContain('勿展示')
 }finally{await hidden.stop()}
})
it('流式开窗先举机，增量只更新草稿，工具执行后才入聊天流，抢占收回草稿',async()=>{
 const {w,begin,delta,done,events,marker,phase,tap,stop}=await lab()
 const signal=()=>JSON.parse(readFileSync(marker,'utf8'))
 try{
   expect(begin()).toBeUndefined()
   expect(events).toHaveLength(0)
   await flush()
   expect(events.at(-1)?.show).toMatchObject({draft:true,kind:'发送消息'})
   const id=signal().id
   expect(signal().app).toBe('qq')
   delta('{"to":"group:1",')
   await flush()
   expect(events.at(-1)?.show).toMatchObject({draft:true,target:'群聊'})
   delta('"text":"月亮')
   delta('不许串入','b')
   await flush()
   expect(events.at(-1)?.show).toMatchObject({draft:true,text:'月亮'})
   delta('\\u5f88');delta('圆[表情包:sticker-1234')
   await flush()
   expect(events.at(-1)?.show).toMatchObject({draft:true,text:'月亮很圆'})
   delta('56789abcdef0.png]"')
   await flush()
   expect(events.at(-1)?.show).toMatchObject({draft:true,sticker:'sticker-123456789abcdef0.png'})
   done('月亮很圆[表情包:sticker-123456789abcdef0.png]');tap.onRoundEnd?.();await flush()
   expect(events.at(-1)?.show).toMatchObject({draft:true,text:'月亮很圆'})
   phase('qq_send');await flush()
   expect(events.at(-1)?.show).toMatchObject({draft:false,sticker:'sticker-123456789abcdef0.png'})
   expect(signal().id).toBe(id)
   expect(JSON.stringify(events)).not.toMatch(/group:|不许串入/)
   phase();await flush()
   begin();delta('{"to":"group:1","text":"撤回');await flush()
   tap.onAbort?.('preempt');await flush()
   expect(signal().until).toBe(0)
   begin();done('新草稿');await flush()
   tap.onEvent({type:'response.created'} as never);await flush()
   expect(await w.panel('state')).toHaveProperty('qq',undefined)
   expect(events.at(-1)).toMatchObject({type:'qq',show:null})
 }finally{await stop()}
})
it('分片不漏未定收件人的正文、半截链接、隐藏私聊、标记或验证码，提前执行不重复',async()=>{
 const {begin,delta,done,events,phase,tap,stop}=await lab('',true)
 try{
   begin('qq_inbox');await flush()
   expect(events).toHaveLength(0)
   begin();delta('{"text":"私人正文","to":"private:');await flush()
   delta('4567"}');await flush()
   done('私人正文','private:4567');await flush()
   expect(events.at(-1)?.show).toMatchObject({draft:true,text:'内容已隐藏'})
   tap.onAbort?.('cancel')
   begin();delta('{"to":"group:1","text":"听说 https://examp');await flush()
   delta('le.org/秘密 验证');await flush()
   delta('码 123456');await flush()
   expect(events.at(-1)?.show).toMatchObject({draft:true,text:'内容已隐藏'})
   phase('qq_send');done('验证码 123456');await flush()
   expect(events.at(-1)?.show).toMatchObject({draft:false,text:'内容已隐藏'})
   expect(JSON.stringify(events)).not.toMatch(/正文|4567|examp|秘密|123456|private:|group:/)
   expect(events.filter(e=>e.show&&(e.show as any).draft===false)).toHaveLength(1)
 }finally{await stop()}
})
it('正在浏览时不盖住网页，退出后恢复 QQ 演出',async()=>{
 const {w,events,call,phase,stop}=await lab()
 // Simulate the Windows surface on all platforms. Keep the real world state machine.
 const desktop={
   webOpen:false,send(){},command(){},open(){},close:async()=>{},state:()=>null,
   async edge(){this.webOpen=true;return {title:'公开文章'}},
   leave(){this.webOpen=false}
 }
 Object.assign(w,{desktop})
 try{
   expect((await w.execute('read',{kind:'go',url:'https://example.org/'})).failed).toBe(false)
   call('qq_send','浏览中');phase('qq_send');await flush()
   expect(events.some(e=>e.type==='qq'&&e.show)).toBe(false)
   phase()
   expect((await w.execute('read',{kind:'leave'})).failed).toBe(false)
   await w.execute('act',{op:'close'})
   w.phone.reset()
   vi.useFakeTimers({toFake:['Date']})
   vi.setSystemTime(Date.now()+120001)
   call('qq_send','欢迎回来');phase('qq_send');await flush()
   expect(events.at(-1)).toMatchObject({type:'qq',show:{target:'群聊',text:'欢迎回来'}})
 }finally{vi.useRealTimers();await stop()}
})
const origin='http://127.0.0.1:12123'
it('名单慢响应不阻塞两类回调，冷拉合并、只更新当前气泡、组别脱敏、超时后回退',async()=>{
 let respond!:(r:Response)=>void
 const pending=new Promise<Response>(resolve=>{respond=resolve})
 const roster=vi.fn().mockReturnValueOnce(pending).mockRejectedValue(Error('offline'))
 vi.stubGlobal('fetch',(url:string,opts:RequestInit)=>url.endsWith('/api/worlds')?Response.json({worlds:[]}):roster(url,opts))
 const {events,call,phase,pushEvent,stop}=await lab(origin)
 try{
   expect(call('qq_send','小猫','group:12345678')).toBeUndefined()
   expect(phase('qq_send')).toBeUndefined()
   expect(roster).not.toHaveBeenCalled()
   await flush()
   expect(events.at(-1)?.show).toMatchObject({target:'群聊'})
   expect(roster).toHaveBeenCalledWith(origin+'/api/webui/providers/world:qqbot/panels/roster/getRoster',
     expect.objectContaining({method:'POST',body:'{"args":[]}',redirect:'error',signal:expect.any(AbortSignal)}))
   phase();phase('qq_send');call('qq_send','一起看星星吧','private:12345678');await flush()
   expect(roster).toHaveBeenCalledOnce()
   respond(Response.json({convs:[
     {address:'private:12345678',label:'小月亮',kind:'private'},
     {address:'group:12345678',label:'星光茶话会 １２３４５６７８',kind:'group'},
     {address:'group:123',label:'１２３４５６７８'},
     {address:'private:678',label:'账号密钥'},
     {address:'group:345',label:'月光'.repeat(20)}
   ]}))
   await vi.waitFor(()=>expect(events.at(-1)?.show).toMatchObject({label:'小月亮',target:'私聊',text:'一起看星星吧'}))
   const next=async(to:string)=>{
     phase();call('qq_send','星星',to);phase('qq_send');await flush()
     return (events.at(-1)?.show as {label?:string}).label
   }
   expect(await next('group:12345678')).toBe('星光茶话会')
   expect(await next('group:123')).toBeUndefined()
   expect(await next('private:678')).toBeUndefined()
   expect([...(await next('group:345'))!].length).toBeLessThanOrEqual(12)
   expect(roster).toHaveBeenCalledOnce()
   const now=Date.now()
   vi.spyOn(Date,'now').mockReturnValue(now+301000)
   expect(await next('group:12345678')).toBeUndefined()
   expect(roster).toHaveBeenCalledTimes(2)
   expect(JSON.stringify(events)).not.toMatch(/12345678|１２３４|密钥|group:|private:|receipt/)
   expect(pushEvent).not.toHaveBeenCalled()
 }finally{vi.restoreAllMocks();vi.unstubAllGlobals();await stop()}
})
it.each(['异常','缺失','超时'])('QQ 名单%s时静默回退，关闭清理',async mode=>{
 const roster=vi.fn(async()=>{
   if(mode==='超时')throw new DOMException('timeout','TimeoutError')
   return mode==='异常'?Response.json({convs:{}}):new Response(null,{status:404})
 })
 vi.stubGlobal('fetch',(url:string)=>url.endsWith('/api/worlds')?Response.json({worlds:[]}):roster())
 const {events,call,phase,stop}=await lab(origin)
 try{
   call('qq_send','星光');phase('qq_send');await flush();await flush()
   phase();call('qq_send','私聊正文','private:123');phase('qq_send');await flush()
   expect(roster).toHaveBeenCalledOnce()
   expect(events[0].show).toMatchObject({target:'群聊'})
   expect(events.at(-1)?.show).toMatchObject({target:'私聊',text:'私聊正文'})
   expect(JSON.stringify(events)).not.toMatch(/label|private:123|group:12345678|error/)
 }finally{vi.unstubAllGlobals();await stop()}
})
it('小窗无法打开或退出时，演出异常不能传出到宿主',()=>{
 vi.useFakeTimers()
 try{
   const sink=vi.fn(()=>{throw Error('window unavailable')})
   const stage=new QqStage(sink)
   stage.start('qq_send')
   expect(sink).not.toHaveBeenCalled()
   expect(()=>vi.advanceTimersByTime(0)).not.toThrow()
   expect(sink).toHaveBeenCalledOnce()
   stage.finish('qq_send')
   expect(()=>vi.advanceTimersByTime(28001)).not.toThrow()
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
it('QQ 开始时只入队，先开始后参数仍然配对，形象仅收动作，结束不冒充送达',async()=>{
 const {dir,w,marker,events,pushEvent,call,phase,stop}=await lab()
 try{
   const before=JSON.stringify(w.tools()),files=readdirSync(dir,{recursive:true})
   expect((await w.panel('state') as {apps:{id:string}[]}).apps.some(a=>a.id==='qq')).toBe(true)
   expect(phase('qq_send')).toBeUndefined()
   call('qq_send','一起喝茶吗？ @小天 [表情包:sticker-123456789abcdef0.webp]')
   expect(events).toHaveLength(0)
   expect(readFileSync(marker,'utf8')).toBe('{}')
   await flush()
   const signal=JSON.parse(readFileSync(marker,'utf8'))
   expect(signal).toEqual({app:'qq',id:expect.any(String),until:expect.any(Number)})
   expect(signal.until).toBeGreaterThan(Date.now())
   expect(w.phone.state().phase).toBe('rest')
   expect(events[0]).toMatchObject({type:'qq',show:{kind:'发送消息',target:'群聊',sticker:'sticker-123456789abcdef0.webp',done:false}})
   expect(JSON.stringify(events)).toContain('一起喝茶吗')
   phase('qq_send');phase()
   await flush()
   expect(events).toHaveLength(2)
   expect(events[1]).toMatchObject({show:{done:true}})
   expect(JSON.stringify(events)).not.toMatch(/group:|138123|小天|送达|已发送|receipt/)
   expect(pushEvent).not.toHaveBeenCalled()
   expect(JSON.stringify(w.tools())).toBe(before)
   expect(JSON.parse(readFileSync(marker,'utf8'))).toEqual(signal)
   expect(readdirSync(dir,{recursive:true})).toEqual(files)
 }finally{await stop()}
})
it('QQ 到期、关窗、取消均收回信号，活动应用优先且不被演出收起',async()=>{
 const {w,tap,phase,marker,stop}=await lab()
 const signal=()=>JSON.parse(readFileSync(marker,'utf8'))
 const show=async()=>{phase('qq_send');phase();await flush()}
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout','setInterval','clearInterval','Date']})
 try{
   await show()
   const id=signal().id
   phase('pet_move_to');phase()
   vi.advanceTimersByTime(27999)
   expect(signal()).toMatchObject({app:'qq',id})
   vi.advanceTimersByTime(1)
   expect(signal()).toMatchObject({app:'',until:0})
   await show()
   expect(signal().app).toBe('')
   vi.advanceTimersByTime(120000)
   await show()
   expect(signal().app).toBe('qq')
   await w.panel('qq-dismiss')
   expect(signal()).toMatchObject({app:'',until:0})
   vi.advanceTimersByTime(120000)
   await show()
   tap.onAbort?.('aborted')
   expect(signal()).toMatchObject({app:'',until:0})
   vi.advanceTimersByTime(120000)
   await show()
   await w.panel('preview-app',{app:'stickers'})
   const active=signal()
   expect(active.app).toBe('stickers')
   await show()
   expect(await w.panel('state')).toHaveProperty('qq',undefined)
   expect(signal()).toEqual(active)
   await w.panel('qq-dismiss')
   expect(signal()).toEqual(active)
   await w.panel('act',{op:'close'})
   expect(signal()).toMatchObject({app:'',until:0})
 }finally{await stop();vi.useRealTimers()}
})
it('独立模式只播 QQ，不向伴随包写动作',async()=>{
 vi.stubGlobal('fetch',async()=>Response.json({worlds:[]}))
 const {events,phase,marker,stop}=await lab(origin)
 try{
   phase('qq_send');await flush()
   expect(events[0]).toMatchObject({type:'qq',show:{done:false}})
   expect(readFileSync(marker,'utf8')).toBe('{}')
 }finally{vi.unstubAllGlobals();await stop()}
})
it('私聊、敏感内容、非 QQ、无参数、过期与取消都不泄露或串话',async()=>{
 const {w,tap,events,call,phase,stop}=await lab()
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout','Date']})
 try{
   call('qq_send','不要展示，密码是小星星','private:12345678');phase('qq_send');await flush()
   expect(events[0]).toMatchObject({show:{target:'私聊',text:'内容已隐藏'}})
   phase();call('qq_send','验证码 ABCXYZ');phase('qq_send');await flush()
   expect(JSON.stringify(events)).not.toMatch(/不要展示|12345678|ABCXYZ/)
   phase();call('qq_send','保密的文字');tap.onAbort?.('aborted')
   phase('qq_send');await flush()
   expect(JSON.stringify(events)).not.toContain('保密的文字')
   phase();await flush()
   vi.advanceTimersByTime(28000)
   expect((await w.panel('state') as {qq?:unknown}).qq).toBeUndefined()
   phase();phase('other_tool');await flush()
   expect(events.at(-1)).toMatchObject({type:'qq',show:null})
 }finally{vi.useRealTimers();await stop()}
})
it.each(['qq_poke','qq_forward_by_id'])('仅有 %s 阶段也演出，关机取消待播',async name=>{
 const {w,events,phase,stop}=await lab()
 try{
   phase(name);await flush()
   expect(events).toHaveLength(1)
   expect(events[0]).toMatchObject({type:'qq',show:{done:false}})
   phase();await w.stop();await flush()
   expect(events.filter(e=>e.type==='qq'&&e.show)).toHaveLength(1)
 }finally{await stop()}
})
it('草稿、当前与左右历史共用 240 字预览，保留数字和中文标点，超长时才加省略号',async()=>{
 const line='先看「猫猫」：15分钟；『小狗』（25分钟）—2026年再看～'
 const full=line+'猫'.repeat(239-Array.from(line).length)+'🐈'
 const row={cursor:1,ts:new Date(Date.now()-1000).toISOString(),source:'qqbot',type:'qq.message',senderKey:'group:1',text:full}
 const {begin,delta,done,phase,w,stop}=await lab('',false,{store:{range:()=>[row]}})
 const state=async()=>{await flush();await flush();return (await w.panel('state') as any).qq}
 try{
   begin();delta('{"to":"group:1","text":"'+full)
   expect((await state()).text).toBe(full)
   done(full+'[表情包:sticker-123456789abcdef0.png]');phase('qq_send');phase()
   expect((await state()).text).toBe(full)
   begin();done(full+'尾');phase('qq_send')
   const qq=await state()
   expect(qq.text).toBe(full+'…')
   expect(qq.history).toEqual([{side:'left',text:full},{side:'right',text:full,sticker:'sticker-123456789abcdef0.png'}])
 }finally{await stop()}
})
it.each([null,false])('未授权私聊预览时隐藏流式正文、图片、联系人且不查历史（%s）',async enabled=>{
 const range=vi.fn(()=>[])
 const {events,phase,capture,begin,delta,done,stop}=await lab('',false,{store:{range}},enabled)
 try{
   begin();delta('{"to":"private:123","text":"月光旅行');phase('qq_send');await flush()
   done('月光旅行','private:123');phase();await flush()
   expect(events.at(-1)?.show).toMatchObject({target:'私聊',text:'内容已隐藏'})
   capture('qq_image',{action:'send',to:'private:123',file:'image-123456789abcdef0.jpg'})
   phase('qq_image');phase();await flush()
   expect(JSON.stringify(events)).not.toMatch(/月光旅行|image-|private:|history|label/)
   expect(range).not.toHaveBeenCalled()
 }finally{await stop()}
})
it('显式允许预览后私聊可读，链接、邮箱、号码、敏感词和录屏设置隐藏整个预览',async()=>{
 const {events,phase,call,stop}=await lab()
 const show=async(text:string)=>{
   call('qq_send',text,'private:123');phase('qq_send');phase();await flush()
   return (events.at(-1)?.show as {text:string}).text
 }
 try{
   expect(await show('用手机看这只猫！ @小七')).toBe('用手机看这只猫！ …')
   for(const msg of ['验证码 1234','密 码 小猫','密钥藏这儿','Token:abcdef','138 1234 5678','11010119900101123X','住址在星光街','我住在明月路一号','OTP 1234',
     '用手机看这只猫！https://example.org/图 @小七','www.example.org','见 example.org/视频','me＠example.org','口令 25','身份证','ＱＱ号：1234',
     '１２３４５６７','一二三四五六七','123-4567','123[微笑]4567','123/4567','月亮'.repeat(123)+'密码[表情包:sticker-123456789abcdef0.png]'])
     expect(await show(msg)).toBe('内容已隐藏')
   expect(await show('一起喝茶吗？ @小天 https://example.com [表情包:sticker-123456789abcdef0.webp]')).toBe('内容已隐藏')
   expect(events.at(-1)?.show).not.toHaveProperty('sticker')
 }finally{await stop()}
 const recording=await lab('',true)
 try{
   recording.call('qq_send','今晚吃什么[表情包:sticker-123456789abcdef0.png]','private:123')
   recording.phase('qq_send');await flush()
   expect(recording.events[0].show).toMatchObject({text:'内容已隐藏'})
   expect(JSON.stringify(recording.events)).not.toMatch(/今晚|sticker-/)
 }finally{await recording.stop()}
})
it('只读不亮屏，不打断上一条，混合工具等动作参数，提醒使用闹钟图标',async()=>{
 const {w,marker,capture,phase,events,stop}=await lab()
 const fire=async(name:string,action:string)=>{
   phase(name);await flush()
   capture(name,{action,content:'晚好',file:'image-123456789abcdef0.jpg'})
   phase();await flush()
 }
 try{
   for(const [name,action] of [['qq_inbox','read'],['qq_history','recent'],['qq_sticker_stats',''],['qq_image','list'],['qq_qzone','feeds'],['qq_reminder','list']])
     await fire(name,action)
   expect(events).toEqual([])
   expect(readFileSync(marker,'utf8')).toBe('{}')
   vi.useFakeTimers({toFake:['Date']})
   vi.setSystemTime(Date.now()+120001)
   await fire('qq_qzone','post')
   expect(events.at(-1)?.show).toMatchObject({kind:'发布动态',text:'晚好'})
   const last=events.at(-1)
   await fire('qq_image','list')
   expect(events.at(-1)).toBe(last)
   await fire('qq_image','save')
   expect(events.at(-1)?.show).toMatchObject({kind:'选取图片'})
   capture('qq_send',{to:'private:1',text:'看这里[图片:image-123456789abcdef0.jpg]'})
   phase('qq_send');phase();await flush()
   expect(events.at(-1)?.show).toMatchObject({text:'看这里',sticker:'image-123456789abcdef0.jpg'})
   expect(w.apps.mapped('qq_reminder')).toBe('clock')
   await fire('qq_reminder','add')
   expect(events.at(-1)?.show).toMatchObject({app:'clock',kind:'设置提醒'})
   expect(JSON.parse(readFileSync(marker,'utf8')).app).toBe('clock')
 }finally{vi.useRealTimers();await stop()}
})
it('连续互动复用同一个动作编号，从最后完成时算满 28 秒才收起',async()=>{
 const {w,events,phase,marker,stop}=await lab()
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout','setInterval','clearInterval','Date']})
 try{
   phase('qq_poke');phase();await flush()
   const first=JSON.parse(readFileSync(marker,'utf8')).id
   vi.advanceTimersByTime(24000)
   phase('qq_send');await flush()
   vi.advanceTimersByTime(8500)
   phase();await flush()
   const until=Date.now()+28000
   expect(events.at(-1)).toMatchObject({show:{done:true,until}})
   vi.advanceTimersByTime(27999)
   expect(JSON.parse(readFileSync(marker,'utf8'))).toMatchObject({id:first,app:'qq'})
   expect(events.some(e=>e.show===null)).toBe(false)
   vi.advanceTimersByTime(1)
   expect(await w.panel('state')).toHaveProperty('qq',undefined)
   expect(events.at(-1)).toMatchObject({show:null})
 }finally{await stop();vi.useRealTimers()}
})
it('长调用和并行调用只从最后一个互动结束计时，不回播早先的气泡',()=>{
 vi.useFakeTimers()
 const events:unknown[]=[]
 const opens:string[]=[]
 const stage=new QqStage((e,opening)=>{events.push(e);if(opening&&e)opens.push(e.kind)})
 try{
   stage.start('qq_forward_by_id')
   vi.advanceTimersByTime(30100)
   expect(stage.state()?.kind).toBe('合并转发')
   stage.start('qq_poke')
   stage.finish('qq_poke')
   vi.advanceTimersByTime(28010)
   expect(stage.state()?.kind).toBe('戳一戳')
   stage.finish('qq_forward_by_id')
   vi.advanceTimersByTime(27999)
   expect(stage.state()).toMatchObject({kind:'戳一戳',done:true})
   expect(events).not.toContain(null)
   expect(opens).toEqual(['合并转发','戳一戳'])
   vi.advanceTimersByTime(1)
   expect(events.at(-1)).toBeNull()
 }finally{stage.stop();vi.useRealTimers()}
})
