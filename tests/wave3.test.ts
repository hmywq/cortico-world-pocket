import {afterEach,expect,it,vi} from 'vitest'
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync,mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import type {WorldHost} from 'cortico/core/types.ts'
import {PocketWorld} from '../src/index.ts'
import {CinemaLink,playlist,nickname,type Packet} from '../src/cinema-link.ts'
import {clips} from '../src/reels.ts'
import {Native} from '../src/native.ts'
import type {PocketSession} from '../src/session.ts'

const items=[{bvid:'BV1234567890',page:1},{bvid:'BV9876543210',page:2}]
const media={...items[0],title:'公开影片',seconds:10,duration:120,frames:38,ended:false,paused:false,wide:true,browser:1}
const clean:Array<()=>Promise<void>>=[]
afterEach(async()=>{
 vi.useRealTimers()
 for(const close of clean.splice(0))await close()
 vi.restoreAllMocks();vi.unstubAllEnvs()
})
async function setup(hidePrivate=false){
 const root=resolve(mkdtempSync('.sandbox-wave3-'))
 const pushEvent=vi.fn().mockResolvedValue({cursor:1})
 const w=new PocketWorld({botDir:root,dataDir:root,cfg:{enabled:true,consoleUrl:'',hidePrivate}})
 const start=()=>w.start({pushEvent} as unknown as WorldHost)
 await start()
 clean.push(async()=>{await w.stop();rmSync(root,{recursive:true,force:true})})
 const s=(w as unknown as {session:PocketSession}).session
 const call=(op:string,a={})=>w.panel('cinema',{op,...a}) as Promise<any>
 const room=(action:string,a={})=>call('room',{action,...a})
 const dates=(action:string,a={})=>call('dates',{action,...a})
 const events:any[]=[]
 w.subscribe(e=>events.push(e))
 return {w,s,root,call,room,dates,pushEvent,events,start}
}
it.runIf(process.platform==='win32')('零脚本覆盖主站、子域、大小写、尾点，拒绝错把同名后缀判作抖音',()=>{
 const chrome=readFileSync('integrations/windows/CinemaChrome.cs','utf8')
 const method=chrome.slice(chrome.indexOf('static bool CleanPage('),chrome.indexOf('    bool CanRead('))
 const cmd="Add-Type -TypeDefinition 'using System; public class Guard {public "+method.replaceAll("'","''")+"}'; "+
  "@('https://DOUYIN.com','https://m.douyin.com./abc','https://www.douyin.com','https://notdouyin.com','https://douyin.com.example.com') | ForEach-Object { [Guard]::CleanPage($_) }"
 expect(execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',cmd],{encoding:'utf8'}).trim().split(/\s+/)).toEqual(['True','True','True','False','False'])
 const edge=readFileSync('integrations/windows/EdgeBrowser.cs','utf8')
 expect(edge).toContain('clock.Stop();navigating=e.NavigationId')
 expect(edge.indexOf('if(douyin||CleanPage(core.Source))')).toBeLessThan(edge.indexOf('clock.Start()'))
 expect(edge).not.toContain('ExecuteScriptAsync(')
 expect(edge).toContain('if(!CanRead())throw new InvalidOperationException()')
 expect(edge).toContain('()=>CanRead()&&version==generation')
})
it('公开短片去重并处理非补零时长，拒绝超长片、无效时长和私人网址',()=>{
 const a={...items[0],title:'风景',duration:'0:9'}
 expect(clips([a,a,{...a,bvid:'file:///movie'},{...a,bvid:items[1].bvid,duration:'3:01'},
  {...a,bvid:items[1].bvid,duration:'0:78'},{...a,bvid:items[1].bvid,duration:'3:00'}]))
  .toEqual(items.map(i=>({title:'风景',bvid:i.bvid})))
})
it('公开流从阅读器取下一批，旧画面事件不触发切片，切换不续播',async()=>{
 const {s,call,w}=await setup()
 const read=vi.spyOn(s.reader,'read')
 for(const i of [0,1])read.mockResolvedValueOnce({items:[{...items[i],title:'风景',duration:'0:20'}],more:i?undefined:'more'} as never)
 await w.panel('preview-app',{app:'cinema'})
 const first=await call('reels',{input:{source:'bili',q:'风景'}})
 expect(first.reel.index).toBe(0)
 const second=await call('chrome',{key:first.key,action:'next'})
 expect(second.film.bvid).toBe(items[1].bvid)
 expect(read.mock.calls[1][0]).toMatchObject({cursor:'more'})
 expect(await call('chrome',{key:first.key,action:'prev'})).toBe(false)
 expect((await call('chrome',{key:second.key,action:'prev'})).seconds).toBe(0)
})
it.each(['solo','together','quiet'] as const)('竖屏切条保留 %s，不闪烁或重复推送，清空上一条进度',async mode=>{
 const {s,call,events}=await setup()
 const send=vi.fn(),pushDeferred=vi.fn()
 Object.assign(s.host!,{modelFacts:{accepts:()=>true},pushDeferred})
 vi.spyOn(s,'desktop','get').mockReturnValue({
   open(){},leave:()=>s.onMedia(),close(){},command(){},send,webOpen:true,edge:async()=>({})
 } as never)
 s.present('cinema')
 const first=await call('reels',{input:{source:'featured'}})
 s.onMedia({...media,bvid:first.film.bvid},first.key)
 s.mode(mode)
 expect(s.progress()?.currentTime).toBe(10)
 if(mode==='together')s.together.pulse({...s.progress()!,ended:true})
 events.length=0;send.mockClear()
 const next=await call('chrome',{key:first.key,action:'next'})
 expect(next.reel.index).toBe(1)
 expect(s.progress()).toBeNull()
 expect(s.together.state().mode).toBe(mode)
 expect(events.filter(e=>e.type==='cowatch')).toEqual([])
 expect(send.mock.calls.filter(([e])=>e.type==='edge-mode')).toEqual([])
 if(mode==='together')expect(pushDeferred.mock.calls[0][0].render()).toBeNull()
})
it('挂载仅按已授权的目录编号取片，上一条循环，播放结束自动下一条，原文件不变',async()=>{
 const {root,w,s,call}=await setup()
 const base=join(root,'films');mkdirSync(base)
 for(const f of ['a.mp4','b.mp4'])writeFileSync(join(base,f),'test')
 await s.cinema.mount(base);s.present('cinema')
 const folder=(await call('list')).folders[0].id
 await expect(call('reels',{input:{source:'local',folder:base}})).rejects.toThrow()
 const first=await call('reels',{input:{source:'local',folder}})
 expect(first.reel).toMatchObject({index:0,total:2})
 const last=await call('chrome',{key:first.key,action:'prev'})
 expect(last.reel.index).toBe(1)
 await call('progress',{key:last.key,media:{...media,bvid:'',ended:true,paused:true}})
 await vi.waitFor(async()=>expect((await call('list')).now?.reel.index).toBe(0))
 expect(readFileSync(join(base,'a.mp4'),'utf8')).toBe('test')
 expect(await w.panel('state')).toMatchObject({framesRequested:0,cowatch:{enabled:false}})
 const leave=vi.fn()
 const desktop=vi.spyOn(s,'desktop','get').mockReturnValue({leave,open(){},close(){},send(){}} as never)
 try{
   await call('unmount',{id:folder})
   expect(leave).toHaveBeenCalledOnce()
   expect(await call('list')).toMatchObject({now:undefined,folders:[],films:[]})
 }finally{desktop.mockRestore()}
})
it('空闲只建议看短片，不自动开播，遵守勿扰与冷却，不唤醒模型',async()=>{
 const {s,w,pushEvent,root,call}=await setup()
 const dir=join(root,'movies');mkdirSync(dir)
 for(let i=0;i<4;i++)writeFileSync(join(dir,i+'.mp4'),'test')
 await s.cinema.mount(dir)
 const desktop=vi.spyOn(s,'desktop','get').mockReturnValue({open(){},leave(){},close(){},command(){},send(){},state(){}} as never)
 expect((await w.panel('rhythm') as any).reels).toBe(false)
 await w.panel('rhythm',{value:{enabled:true,qq:false,cinema:false,reels:true}})
 const queue=vi.fn()
 s.host!.pushDeferred=queue
 vi.useFakeTimers({toFake:['Date']})
 vi.setSystemTime(new Date(Date.now()+86400000).setUTCHours(16))
 s.rhythm!.tick(Date.now())
 expect(queue).not.toHaveBeenCalled()
 vi.setSystemTime(Date.now()+12*3600000)
 s.rhythm!.tick(Date.now())
 expect(queue.mock.calls[0][0].render()).toContain('竖屏短片')
 s.rhythm!.tick(Date.now()+60000)
 expect(queue).toHaveBeenCalledOnce()
 expect(s.phone.state().phase).toBe('rest')
 expect((await call('list')).now).toBeUndefined()
 expect(pushEvent).not.toHaveBeenCalled();desktop.mockRestore()
})
it('双机只允许公开 BV 和分 P，禁止透传网址、路径及账户字段',async()=>{
 const {room}=await setup()
 for(const extra of [{url:'https://example.org'},{path:'private.mov'},{proxy:'localhost'},{uid:42}]){
   expect(playlist.safeParse([{...items[0],...extra}]).success).toBe(false)
 }
 for(const name of ['private:42','secret','https://example.org','a/b','123456'])expect(nickname.safeParse(name).success).toBe(false)
 await expect(room('host',{items:[{id:'a'}],name:'星星'})).rejects.toThrow()
})
it('回环双向握手拒绝错误配对码，消息只包含公开状态，退出后断开',async()=>{
 const got:Packet[]=[],left=vi.fn()
 const host=new CinemaLink(()=>{},()=>{},left),guest=new CinemaLink(()=>{},p=>got.push(p),()=>{})
 try{
   const code=(await host.listen('星星'))!
   await expect(guest.join('小月',code.slice(0,-1)+(code.endsWith('0')?'1':'0'))).rejects.toThrow()
   expect(host.connected).toBe(false)
   await guest.join('小月',code)
   expect(host.partner).toBe('小月');expect(guest.id).toBe(host.id)
   const frame:Packet={type:'state',session:host.id,version:1,...items[0],sequence:0,seconds:12,paused:false}
   expect(()=>host.send({...frame,src:'private'} as Packet)).toThrow()
   host.send(frame)
   await vi.waitFor(()=>expect(got).toEqual([frame]))
   guest.close();await vi.waitFor(()=>expect(left).toHaveBeenCalledOnce())
 }finally{guest.close();host.close()}
})
it('两台手机握手进入影院，副机暂停、校准、切集及断线单机回退',async()=>{
 const a=await setup(),b=await setup()
 const {code}=await a.room('host',{name:'主位',items})
 await b.room('join',{name:'伙伴',code})
 const state=async()=> (await b.call('list')).now
 await vi.waitFor(async()=>expect((await state())?.cinemaSession?.connected).toBe(true))
 expect((await state()).cinemaSession.id).toBe((await a.call('list')).now.cinemaSession.id)
 a.s.onMedia(media);b.s.onMedia({...media,seconds:41})
 // Cross a progress publication with the guest request for the preceding version.
 await b.room('control',{command:'pause'})
 await vi.waitFor(()=>expect(b.events.some(e=>e.type==='cinema-sync'&&e.op==='align')).toBe(true))
 await vi.waitFor(async()=>expect((await state()).coWatchSync.paused).toBe(true))
 await a.room('control',{command:'next'})
 await vi.waitFor(async()=>expect((await state()).film).toMatchObject(items[1]))
 const old=(b.s.cinema.room as any).link as CinemaLink
 old.send({type:'request',session:old.id,version:1,op:'prev'})
 const key=(await state()).key
 await a.w.stop()
 await vi.waitFor(async()=>expect((await state()).cinemaSession).toBeUndefined())
 expect((await state()).key).toBe(key)
})
it('舞台检测只读取已激活实例的主副位和端口，双端就绪免输码，清除临时配对信息',async()=>{
 const a=await setup(),b=await setup()
 const d=join(a.root,'temp');mkdirSync(d)
 for(const key of ['TMP','TEMP','TMPDIR'])vi.stubEnv(key,d)
 const data={connected:true,role:'host',stagePort:40001,unused:randomUUID()}
 const request=vi.fn(async(url:string)=>Response.json(url.endsWith('/api/worlds')?{worlds:[{id:'duo-stage',status:'active'}]}:data))
 const native=new Native('http://127.0.0.1:30123',a.root,request)
 const stage=await native.stage(a.s.life!.signal)
 expect(stage).toEqual({role:'host',stagePort:40001})
 expect(request.mock.calls.at(-1)?.[0]).toMatch(/duo-stage\/panels\/stage\/status$/)
 vi.spyOn(a.s.native,'stage').mockResolvedValue(stage)
 vi.spyOn(b.s.native,'stage').mockResolvedValue({role:'guest',stagePort:40001})
 expect(await a.room('stage',{name:'星星',items})).toEqual({waiting:true})
 await b.room('stage',{name:'月亮'})
 expect(readdirSync(d)).toEqual([])
 await vi.waitFor(async()=>expect((await b.call('list')).now?.cinemaSession.partner).toBe('星星'))
})
it('原生提醒只读核时，本机约片重启后只提醒一次，点开播才播放',async()=>{
 const {w,s,dates,start,events,call,pushEvent}=await setup()
 vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout']})
 vi.setSystemTime(new Date('2026-12-31T04:00:00Z'))
 const at=Date.now()+360000
 const input={items,at,alarm:'a1',partner:'小月',remind:true}
 const alarm={at,setAt:Date.now(),id:'a1',note:'原生提醒',verified:true,daily:false}
 const alarms=vi.spyOn(s.native,'alarms').mockResolvedValue({items:[alarm],timezone:'Asia/Shanghai'})
 await expect(dates('add',{input:{...input,at:at+1}})).rejects.toThrow()
 await dates('add',{input})
 expect((await w.panel('alarms') as any).items).toHaveLength(2)
 await w.stop();await start();w.subscribe(e=>events.push(e))
 alarms.mockRejectedValue(Error('离线'))
 expect((await w.panel('alarms') as any).items[0].cinema).toBe(true)
 await vi.advanceTimersByTimeAsync(60001)
 expect(events.filter(e=>e.message?.includes('还有 5 分钟'))).toHaveLength(1)
 expect(s.badge).toMatchObject({kind:'clock',detail:expect.stringContaining('小月')})
 await vi.advanceTimersByTimeAsync(300001)
 expect((await call('list')).now).toBeUndefined()
 expect(w.phone.state().phase).toBe('rest')
 await dates('start',{id:(await dates('list')).plans[0].id})
 expect((await call('list')).now.film).toMatchObject(items[0])
 expect((await dates('list')).plans[0].done).toBe(true)
 expect(events.filter(e=>e.message?.startsWith('开播提醒'))).toHaveLength(1)
 expect(pushEvent).not.toHaveBeenCalled()
})
it('放映邀请两次确认间插入便签显示，仍按原场次发送并更新横幅',async()=>{
 const {w,s,room,call,pushEvent}=await setup()
 vi.spyOn(s.native,'qqRoster').mockResolvedValue({selfId:22001,groups:[],privates:[42001],convs:[]})
 const {id}=await s.inbox.panel({op:'refresh'})
 await w.panel('qq-phone',{op:'select',id})
 await room('single',{name:'星星',items})
 const {key}=(await call('list')).now
 const send=vi.fn()
 const desktop=vi.spyOn(s,'desktop','get').mockReturnValue({send} as never)
 try{
   expect(await call('chrome',{key,action:'invite'})).toMatchObject({confirm:true})
   expect(pushEvent).not.toHaveBeenCalled()
   s.display('notes',{action:'save'})
   expect(s.lastDisplay?.app).toBe('notes')
   expect((await call('chrome',{key,action:'confirm-invite'})).message).toContain('已交给桌宠')
   expect(pushEvent).toHaveBeenCalledOnce()
   expect(send).toHaveBeenLastCalledWith({type:'edge-cinema',action:expect.objectContaining({op:'invitation',key,on:false})})
 }finally{desktop.mockRestore()}
})
it.each(['cinema','qq'])('卸载 %s 立即撤销约片邀请，重装后旧确认不能发送',async app=>{
 vi.useFakeTimers({toFake:['Date'],now:new Date('2027-01-01T12:00:00+08:00')})
 const {w,s,dates,events,pushEvent,call}=await setup()
 vi.spyOn(s.native,'qqRoster').mockResolvedValue({selfId:22001,groups:[],privates:[42001],convs:[]})
 const friend=await s.inbox.panel({op:'refresh'})
 await w.panel('qq-phone',{op:'select',id:friend.id})
 const {key}=await call('play',items[0])
 const {id}=await dates('add',{input:{items,at:Date.now()+900000,partner:'月亮'}})
 expect(await dates('invite',{id})).toMatchObject({confirm:true})
 await w.panel('catalog',{op:'install',id:app,on:false})
 expect(s.cinema.activeKey).toBe(app==='cinema'?undefined:key)
 expect(events).toContainEqual({type:'cinema-notice',message:'已取消邀请'})
 await w.panel('catalog',{op:'install',id:app,on:true})
 expect((await dates('invite',{id,confirm:true})).message).toContain('重新核对')
 expect(pushEvent).not.toHaveBeenCalled()
})
it('从商店卸载小电视，没有切页事件也能退出残留的桌面播放视口',async()=>{
 const {w,s}=await setup()
 await w.panel('preview-app',{app:'store'})
 const leave=vi.fn()
 const desktop=vi.spyOn(s,'desktop','get').mockReturnValue({leave,webOpen:true,send(){},open(){}} as never)
 try{
   await w.panel('catalog',{op:'install',id:'cinema',on:false})
   expect(leave).toHaveBeenCalledOnce()
 }finally{desktop.mockRestore()}
})
it('QQ 邀请仅好友、需再确认，冷却与隐私在提交端守住，未连接时只显示气泡',async()=>{
 const {w,s,dates,pushEvent}=await setup()
 const {id}=await dates('add',{input:{at:Date.now()+900000,items,partner:'月亮'}})
 const ask=(confirm=false)=>dates('invite',{id,confirm})
 expect((await ask()).message).toContain('仅本机')
 const live={selfId:22001,groups:[32001],privates:[42001],convs:[{address:'private:42001',lastMessageAt:new Date().toISOString()}]}
 vi.spyOn(s.native,'qqRoster').mockResolvedValue(live)
 const qq=await w.panel('qq-phone',{op:'refresh'}) as any
 expect((await ask()).confirm).toBeFalsy()
 await w.panel('qq-phone',{op:'select',id:qq.threads[1].id})
 expect((await ask()).confirm).toBeFalsy()
 await w.panel('qq-phone',{op:'select',id:qq.threads[0].id})
 expect((await ask()).confirm).toBe(true)
 await w.panel('qq-phone',{op:'privacy',on:true})
 expect((await ask(true)).message).toContain('隐私')
 await w.panel('qq-phone',{op:'privacy',on:false})
 expect((await ask(true)).confirm).toBe(false)
 expect((await ask()).message).toContain('请先在 QQ 选中')
 expect(pushEvent).not.toHaveBeenCalled()
 await w.panel('qq-phone',{op:'select',id:qq.threads[0].id})
 expect((await ask()).confirm).toBe(true)
 await ask(true);expect((await ask()).message).toContain('冷却')
 expect(pushEvent).toHaveBeenCalledOnce()
 expect(pushEvent.mock.calls[0][0].text).not.toMatch(/BV|月亮|https:/)
 const locked=await setup(true)
 const row=await locked.dates('add',{input:{at:Date.now()+900000,items,partner:'星星'}})
 expect((await locked.dates('invite',{id:row.id})).message).toContain('隐私')
 expect(locked.pushEvent).not.toHaveBeenCalled()
})
it.each(['12:00','01:00'])('北京时间 %s QQ 切号撤销待确认的约片，需重新选人，发送去重按账号隔离',async time=>{
 vi.useFakeTimers({toFake:['Date'],now:new Date('2027-01-01T'+time+':00+08:00')})
 const {s,dates,events,pushEvent}=await setup()
 const live={selfId:22001,groups:[],privates:[42001],convs:[]}
 const roster=vi.spyOn(s.native,'qqRoster').mockResolvedValue(live)
 const qq=(arg:Record<string,unknown>)=>s.inbox.panel(arg)
 const first=await qq({op:'refresh'})
 await qq({op:'select',id:first.id})
 const request={op:'send',requestId:randomUUID(),text:'收到'}
 await qq({...request,id:first.id})
 const {id}=await dates('add',{input:{at:Date.now()+900000,items,partner:'月亮'}})
 expect((await dates('invite',{id})).confirm).toBe(true)
 roster.mockResolvedValue({...live,selfId:22002})
 const next=await qq({op:'refresh'})
 expect(next.account).toBe('22002')
 if(time==='01:00')expect(events.filter(event=>event.type==='cinema-notice')).toHaveLength(0)
 else expect(events).toContainEqual({type:'cinema-notice',message:'已取消邀请'})
 expect(s.inbox.inviteTarget).toBe('')
 expect((await dates('invite',{id,confirm:true})).message).toContain('重新核对')
 expect(pushEvent).toHaveBeenCalledOnce()
 await qq({op:'select',id:next.id})
 await qq({...request,id:next.id})
 await expect(qq({...request,id:next.id})).rejects.toThrow('会话已变化')
 expect(pushEvent).toHaveBeenCalledTimes(2)
})
