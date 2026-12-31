import {it,expect,vi,afterEach} from 'vitest'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {zipSync} from 'fflate'
import {createCanvas} from '@napi-rs/canvas'
import type {EventEnvelope,WorldHost} from 'cortico/core/types.ts'
import {PocketWorld} from '../src/index.ts'
import {silent} from '../src/rhythm.ts'
import type {PocketSession} from '../src/session.ts'

const live={selfId:32001,groups:[42001],privates:[52001],convs:[
  {address:'group:42001',label:'山顶观察组',active:true},
  {address:'private:52001',label:'风铃',active:false},
  {address:'group:1',label:'已移除',active:true}]}
const cleanups:Array<()=>Promise<void>>=[]
afterEach(async()=>{vi.useRealTimers();vi.restoreAllMocks();for(const close of cleanups.splice(0))await close()})
async function setup(recording=false){
 const root=resolve(mkdtempSync('.sandbox-wave2-'))
 const w=new PocketWorld({dataDir:root,botDir:root,cfg:{enabled:true,consoleUrl:'',hidePrivate:recording}})
 const events:EventEnvelope[]=[],updates:any[]=[]
 const pushEvent=vi.fn().mockResolvedValue({cursor:100})
 const host={pushEvent,store:{latestCursor:()=>events.length,
   range:({fromCursor=1}:any)=>events.slice(fromCursor-1)}}
 await w.start(host as unknown as WorldHost)
 cleanups.push(async()=>{await w.stop();rmSync(root,{recursive:true,force:true})})
 w.subscribe(e=>updates.push(e))
 const s=(w as unknown as {session:PocketSession}).session
 const roster=vi.spyOn(s.native,'qqRoster').mockResolvedValue(live)
 const panel=(method:string,arg={})=>w.panel(method,arg) as Promise<any>
 const qq=(arg={})=>panel('qq-phone',arg)
 const receive=(text:string,address='group:42001',extra={})=>events.push({
   source:'qqbot',origin:'external',type:'qq.message',senderKey:address,ts:new Date().toISOString(),text,cursor:events.length+1,...extra
 })
 return {root,s,w,roster,panel,qq,updates,pushEvent,receive}
}
function png(color:string){
 const c=createCanvas(20,20),ctx=c.getContext('2d')
 ctx.fillStyle=color;ctx.fillRect(0,0,20,20)
 return c.toBuffer('image/png')
}
async function upload(panel:(m:string,a:object)=>Promise<any>,files:Record<string,Uint8Array>,emotion='未知'){
 const send=(a:object)=>panel('sticker-import',a)
 const {token}=await send({op:'begin',emotion,files:Object.entries(files).map(([name,b])=>({name,size:b.length}))})
 for(const [index,b] of Object.values(files).entries()){
   for(let offset=0;offset<b.length;offset+=262144)
     await send({op:'chunk',token,index,offset,bytes:Buffer.from(b.subarray(offset,offset+262144)).toString('base64')})
 }
 return send({op:'commit',confirm:true,token})
}

it('名单只含监听对象，同步事件只推未读计数，切换只清当前会话，隐私服务端打码',async()=>{
 const {s,updates,qq,receive,root}=await setup()
 const a=await qq()
 expect(a).toMatchObject({account:'32001',masked:false,writable:true,count:0})
 expect(a.threads.map((t:any)=>t.name)).toEqual(['山顶观察组','风铃'])
 receive('群里的照片');receive('明天见','private:52001')
 receive('过滤','group:1');receive('过滤','group:42001',{origin:'internal'})
 receive('过滤','group:42001',{meta:{self:true}})
 await s.inbox.refresh()
 expect(updates.at(-1)).toMatchObject({type:'qq-update',count:2})
 expect(JSON.stringify(updates)).not.toMatch(/照片|风铃|52001/)
 const b=await qq({op:'select',id:a.threads[1].id})
 expect(b.count).toBe(1);expect(b.messages[0].text).toBe('明天见')
 const masked=await qq({op:'privacy',on:true})
 expect(masked).toMatchObject({masked:true,messages:[],writable:false})
 expect(JSON.stringify(masked)).not.toMatch(/32001|42001|52001|山顶观察组|风铃|明天见|照片/)
 expect((await qq({op:'privacy',on:false})).messages[0].text).toBe('明天见')
 expect(readFileSync(join(root,'pocket','notes.sqlite')).includes(Buffer.from('明天见'))).toBe(false)
})
it('读取混合未读箱，账号隔离、消息去重、不改插件未读箱',async()=>{
 const {s,root,qq,receive}=await setup()
 const file=join(root,'qqbot-inbox.json')
 const row={id:1,selfId:32001,address:'group:42001',receivedAt:Date.now(),kind:'message',
   event:{user_id:80001,message_type:'group',group_id:42001,message_id:81,message:[{type:'text',data:{text:'春风'}}]}}
 const original=JSON.stringify({version:1,items:[row,{...row,id:2,selfId:9},{...row,id:3,address:'private:52001'}]})
 writeFileSync(file,original)
 const first=await qq()
 expect(first.count).toBe(1);expect(first.messages[0].text).toBe('春风')
 receive('【QQ 群】#81 春风')
 await s.inbox.refresh()
 expect((await qq()).messages).toHaveLength(1)
 await qq({op:'select',id:first.id})
 expect((await qq()).count).toBe(0)
 expect(readFileSync(file,'utf8')).toBe(original)
})
it('录屏保护不可从面板解除，不带出群名、正文、图片，也不外发',async()=>{
 const {qq,s,pushEvent}=await setup(true)
 const a=await qq({op:'refresh'})
 expect(await qq({op:'privacy',on:false})).toMatchObject({locked:true,masked:true})
 await expect(qq({op:'send',id:a.id,text:'保密',requestId:randomUUID()})).rejects.toThrow()
 expect(JSON.stringify(s.preview({text:'保密',label:'山顶观察组',sticker:'a',app:'qq'} as never))).not.toMatch(/保密|山顶|sticker/)
 expect(pushEvent).not.toHaveBeenCalled()
})
it('发送重验账号与目标，防重放，预览只在本机，不误报送达',async()=>{
 const {qq,roster,pushEvent}=await setup()
 const a=await qq(),request={op:'send',text:'收到',id:a.id,requestId:randomUUID()}
 expect((await qq(request)).messages.at(-1).status).toBe('已交给桌宠')
 expect(pushEvent).toHaveBeenCalledWith(expect.objectContaining({type:'pocket.qq-request',origin:'external',text:expect.stringContaining('"to":"group:42001"')}),{trigger:'flush'})
 await expect(qq(request)).rejects.toThrow()
 roster.mockResolvedValue({...live,selfId:33333})
 await expect(qq({...request,requestId:randomUUID()})).rejects.toThrow()
 expect(pushEvent).toHaveBeenCalledOnce()
})
it('无插件本地练习不外发，接回插件后拒绝旧目标',async()=>{
 const {qq,roster,pushEvent}=await setup()
 roster.mockRejectedValueOnce(Error())
 const a=await qq()
 expect(a.local).toBe(true)
 const send={op:'send',id:a.id,text:'你好',requestId:randomUUID()}
 expect((await qq(send)).messages.at(-1).status).toBe('仅本机')
 await qq({op:'refresh'})
 await expect(qq({...send,requestId:randomUUID()})).rejects.toThrow()
 expect(pushEvent).not.toHaveBeenCalled()
})
it('主动查收只定位首个未读，桌宠可切换并看到计数，工具和广播均不回显正文',async()=>{
 const {qq,w,s,receive,updates}=await setup()
 await qq()
 receive('私聊测试正文','private:52001')
 await s.inbox.refresh()
 const result=await w.tools()[0].handler({op:'open',app:'qq'},{} as never)
 expect(JSON.stringify(result)).not.toMatch(/私聊测试正文|52001|风铃/)
 expect(JSON.stringify(updates)).not.toMatch(/私聊测试正文|52001|风铃/)
 expect((await qq()).messages[0].text).toBe('私聊测试正文')
 expect(s.inbox.unread).toBe(1)
})
it('导入分片绑定批次、下标与偏移，取消后拒绝回放',async()=>{
 const {panel}=await setup()
 const imp=(arg:object)=>panel('sticker-import',arg)
 const p=png('red')
 const {token}=await imp({op:'begin',files:[{name:'a.png',size:p.length}],emotion:'开心'})
 const chunk={op:'chunk',token,index:0,offset:0,bytes:p.toString('base64')}
 await expect(imp({...chunk,offset:1})).rejects.toThrow()
 await imp(chunk)
 await expect(imp(chunk)).rejects.toThrow()
 await imp({op:'cancel',token})
 await expect(imp({op:'commit',token,confirm:true})).rejects.toThrow()
 expect((await panel('stickers')).items).toEqual([])
})
it('多图与 ZIP 原子去重和 17 类映射，旧索引回写后保留图片，图片走原生文件标记',async()=>{
 const {panel,qq,root,pushEvent,s}=await setup()
 const red=png('red'),blue=png('blue')
 const pack=zipSync({'happy/晴天.png':red,'喜欢/晚霞.png':blue})
 expect(await upload(panel,{'整包.zip':pack,'副本.png':red})).toEqual({added:2,skipped:1})
 const rows=await panel('stickers')
 expect(rows.moods).toHaveLength(17)
 expect(rows.items.map((i:any)=>i.emotion)).toEqual(['开心','喜欢'])
 const original=JSON.parse(readFileSync(join(root,'sticker-index.json'),'utf8'))
 original[Object.keys(original)[0]].alias='晴空万里'
 writeFileSync(join(root,'sticker-index.json'),JSON.stringify(original))
 expect((await s.stickers!.pick({kind:'pick',q:'晴空万里'})).files).toEqual([rows.items[0].file])
 writeFileSync(join(root,'sticker-index.json'),'{}')
 expect((await panel('stickers')).items).toHaveLength(2)
 const {id}=await qq(),file=rows.items[0].file
 await qq({op:'send',id,file,requestId:randomUUID()})
 expect(pushEvent.mock.calls[0][0].text).toContain('[表情包:'+file+']')
 expect((await panel('sticker-duel',{file})).reason).toContain('冷却')
 expect(s.stickers!.policy.state().remaining).toBeGreaterThan(0)
})
it('整批拒绝伪造、超限、路径穿越、压缩炸弹、伪造 CRC 和嵌套压缩包，失败不写半包',async()=>{
 const {panel,root}=await setup()
 const a=png('green'),bogus=Buffer.from(a);bogus.fill(0,29,bogus.length-12)
 const corrupt=zipSync({'file.png':a},{level:0});corrupt[40]^=1
 for(const input of [
   {'x.gif':a},{'x.png':bogus},{'x.png':new Uint8Array(4194305)},
   {'x.zip':zipSync({'../outside.png':a})},{'x.zip':zipSync({'C:/a.png':a})},
   {'x.zip':zipSync({'bad.zip':corrupt})},{'x.zip':corrupt},
   {'x.zip':zipSync({'huge.png':new Uint8Array(4194305)})}
 ] as Array<Record<string,Uint8Array>>)
   await expect(upload(panel,{'ok.png':a,...input})).rejects.toThrow()
 expect(existsSync(join(root,'sticker-index.json'))).toBe(false)
 expect(readdirSync(root)).toEqual(['pocket'])
})
it('概率两端确定、自由发图、跨场景冷却与旧别名共存',async()=>{
 const {panel,s,qq,pushEvent}=await setup()
 await upload(panel,{'可爱.png':png('red')},'喜欢')
 const configure=(chance:number)=>panel('sticker-policy',{value:{mode:'prob',chance,cooldown:30}})
 await configure(0)
 expect(s.stickers!.policy.allow(true)).toContain('不发图')
 await configure(100)
 expect(s.stickers!.policy.allow(true)).toBe('')
 const {items}=await panel('stickers'),file=items[0].file
 expect(await panel('sticker-duel',{file})).toEqual({ok:true})
 const {id}=await qq()
 await expect(qq({op:'send',id,file,requestId:randomUUID()})).rejects.toThrow('冷却')
 expect(pushEvent).not.toHaveBeenCalled()
})
it('新装不主动提醒，启用后遵守跨夜勿扰、使用中和冷却，未读只给灵感',async()=>{
 vi.useFakeTimers({toFake:['Date']})
 vi.setSystemTime(new Date('2026-12-29T02:00:00Z'))
 const {s,panel,pushEvent}=await setup()
 const queue=vi.fn()
 s.host!.pushDeferred=queue
 expect(silent(23,23,8)&&silent(7,23,8)&&!silent(8,23,8)).toBe(true)
 const tick=(min:number)=>{
   vi.setSystemTime(Date.now()+min*60000)
   s.rhythm!.tick(Date.now())
 }
 expect(await panel('rhythm')).toMatchObject({enabled:false,video:true,games:true,music:false,share:false})
 tick(90)
 await panel('rhythm',{value:{enabled:true,quiet:true}})
 tick(60)
 await panel('rhythm',{value:{enabled:true}})
 tick(9)
 s.phone.open('home')
 tick(1)
 s.phone.reset()
 vi.spyOn(s.inbox,'unread','get').mockReturnValue(1)
 tick(9)
 expect(queue).not.toHaveBeenCalled()
 tick(1)
 expect(queue.mock.calls[0][0].render()).toContain('未读')
 tick(59)
 expect(queue).toHaveBeenCalledOnce()
 vi.spyOn(s.inbox,'unread','get').mockReturnValue(0)
 tick(1)
 expect(queue.mock.calls[1][0].render()).toContain('小电视')
 await panel('rhythm',{value:{enabled:false}})
 tick(140)
 expect(queue).toHaveBeenCalledTimes(2)
 expect(s.phone.state().phase).toBe('rest')
 expect(pushEvent).not.toHaveBeenCalled()
})
