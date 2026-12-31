import {afterEach,it,expect,vi} from 'vitest'
import {mkdtempSync,rmSync} from 'node:fs'
import {PocketWorld} from '../src/index.ts'
import {GameRegistry} from '../src/games.ts'
import type {PocketSession} from '../src/session.ts'

const clean:Array<()=>Promise<void>>=[]
afterEach(async()=>{vi.useRealTimers();while(clean.length)await clean.pop()!()})
async function setup(hidePrivate=false){
 const root=mkdtempSync('.sandbox-alive-')
 const w=new PocketWorld({dataDir:root,botDir:root,cfg:{enabled:true,consoleUrl:'',hidePrivate}})
 clean.push(async()=>{await w.stop();rmSync(root,{recursive:true,force:true})})
 await w.start({} as never)
 for(const id of ['music','footprint'])await w.panel('catalog',{op:'install',id,on:true})
 const s=(w as unknown as {session:PocketSession}).session
 const call=async(op:string,args:object={},app?:string)=>{
   const v=await w.tools()[0].handler({op,app,args},{} as never) as {text:string}
   return JSON.parse(v.text)
 }
 return {w,s,call,open:(app:string)=>call('open',{},app)}
}
it('同一个世界重启后，首次再进游乐厅仍广播一次灵动岛活动',async()=>{
 const {w,open}=await setup()
 const visit=async()=>{
   const labels:unknown[]=[]
   w.subscribe(e=>{if(e.type==='activity')labels.push(e.label)})
   expect((await open('arcade')).app).toBe('arcade')
   expect(labels).toEqual(['🎮 逛游乐厅'])
 }
 await visit()
 await w.stop()
 await w.start({} as never)
 await visit()
})

it('只在应用内开放棋局、专注与安全足迹，保留原有棋手与回合校验',async()=>{
 const {w,s,call,open}=await setup()
 expect(w.tools().map(t=>t.name)).toEqual(['pocket_use'])
 expect((await call('arcade',{do:'solo',game:'four'})).ok).toBe(false)
 expect((await open('arcade')).actions.arcade).toContain('move')
 const first=await call('arcade',{do:'solo',game:'four'})
 expect(first).toMatchObject({game:'four',turn:1,seat:1})
 expect((await call('arcade',{do:'move',cell:3,version:first.version})).last).toBe(38)
 expect((await call('arcade',{do:'move',cell:4,version:first.version})).ok).toBe(false)
 expect((await call('arcade',{do:'resign'})).result).toBe(2)
 expect((await call('arcade',{do:'again'})).round).toBe(2)
 await call('arcade',{do:'leave'})
 expect((await call('arcade',{do:'versus',game:'gomoku'})).seat).toBe(2)
 const human=await s.arcade.panel({op:'state'})
 await s.arcade.panel({op:'act',version:1,session:human.session,action:{op:'move',cell:60}})
 expect((await call('arcade',{do:'move',cell:59})).last).toBe(59)
 await call('arcade',{do:'leave'})
 expect((await open('study')).actions.study).toContain('start')
 expect((await call('study',{do:'start',minutes:25})).focus.mode).toBe('pomodoro')
 expect((await call('study',{do:'pause'})).focus.paused).toBe(true)
 expect((await call('study',{do:'resume'})).focus.paused).toBe(false)
 expect((await call('study',{do:'finish'})).focus).toBeNull()
 expect((await call('study',{do:'settings',key:'share',on:false})).ok).toBe(false)
 s.record('music','向日葵');s.record('browser','网页私事');s.record('qq','私聊正文')
 await open('footprint')
 const summary=JSON.stringify(await call('footprint',{do:'recent'}))
 expect(summary).toMatch(/四子棋/);expect(summary).toContain('番茄钟');expect(summary).toContain('向日葵')
 expect(summary).not.toMatch(/私聊正文|网页私事|session|QQ/)
 s.ctx.cfg.hidePrivate=true
 expect(JSON.stringify(await call('footprint',{do:'today'}))).not.toContain('向日葵')
})

it('全部内置应用有屏幕动作，展示数据不含照片、路径、联系人或令牌',async()=>{
 const {open,call,w,s}=await setup()
 await w.panel('catalog',{op:'install',id:'memory',on:true})
 expect(w.apps.list()).toHaveLength(14)
 for(const {id} of w.apps.list()){
   const reply=await open(id)
   expect(reply.app,id).toBe(id)
   const keys=Object.keys(reply.actions)
   expect(keys.length,id).toBeGreaterThan(0)
   for(const op of keys)expect(w.apps.owner(op)).toBe(id)
 }
 expect(await call('appearance',{do:'theme',mode:'dark'})).toMatchObject({ok:true,mode:'dark'})
 expect(await call('appearance',{do:'style',blur:6})).toMatchObject({ok:true,blur:6})
 expect((await call('appearance',{do:'rhythm',enabled:true})).ok).toBe(false)
 await open('memory')
 expect(await call('journal')).toMatchObject({ok:true,online:false})
 await open('album')
 expect(await call('photos',{do:'list'})).toEqual({ok:true,total:0,items:[],hint:expect.stringContaining('capture')})
 await open('qq')
 expect((await call('messages',{do:'send'})).ok).toBe(false)
 expect(await call('messages',{do:'focus'})).toMatchObject({ok:true,unread:0})
 await open('notes')
 expect(await call('organizer',{do:'preview'})).toMatchObject({ok:true,count:0})
 expect((await call('appearance',{do:'state'})).ok).toBe(false)
 await open('store')
 expect((await call('library')).items.length).toBeGreaterThan(0)
 expect(s.store.rev).toBe(0)
})

it('小游戏中途 resign 回大厅不计分，桌宠不能替主人退出',async()=>{
 const {w,open,call}=await setup()
 await open('arcade')
 const play=(args:object)=>call('arcade',args)
 expect(await play({do:'solo',game:'pairs'})).toMatchObject({id:'pairs'})
 expect(await play({do:'move',cell:0})).toMatchObject({moves:1})
 expect(await play({do:'resign'})).toEqual({ok:true,mode:'idle'})
 expect(await play({do:'state'})).toEqual({ok:true,mode:'idle'})
 expect(await w.panel('footprint')).toMatchObject({items:[]})
 await w.panel('arcade',{op:'mini',game:'three'})
 expect((await play({do:'resign'})).ok).toBe(false)
 expect(await play({do:'state'})).toMatchObject({id:'three',moves:0})
})

it('第三方一行注册自动上架、回执不暴露隐藏状态、结算一次，注销后恢复',async()=>{
 const {w,open,call,s}=await setup()
 const dispose=w.games.register({id:'guess',name:'猜一格',columns:2,help:'点左侧',start(){
   let hit=false
   return {view:()=>({cells:['左','右'],status:'挑一格',result:hit?'胜':undefined,secret:'未翻开'}),
     move(i){hit=i===0}}
 }})
 await open('arcade')
 const play=(args:object)=>call('arcade',args)
 expect((await play({do:'games'})).items.map((i:{id:string})=>i.id)).toEqual(['three','pairs','guess'])
 const state=await play({do:'solo',game:'guess'})
 expect(JSON.stringify(state)).not.toMatch(/session|secret|未翻开/)
 expect((await play({do:'move',cell:0})).result).toBe('胜')
 expect((await play({do:'move',cell:0})).ok).toBe(false)
 expect(s.store.footprint.list({}).items.map(i=>i.title)).toEqual(['猜一格 · 单机 · 胜'])
 dispose()
 expect((await play({do:'solo',game:'guess'})).ok).toBe(false)
 expect((await play({do:'solo',game:'pairs'})).cells).toEqual(Array(12).fill(''))
 expect((await play({do:'move',cell:0})).cells.filter(Boolean)).toHaveLength(1)
 await play({do:'leave'})
 await play({do:'solo',game:'three'})
 expect((await play({do:'move',cell:0})).cells.filter(Boolean)).toHaveLength(2)
})

it.each(['落子异常','读盘异常','格式错误','尺寸错误'])('小游戏%s时清局通知，不计分，旧回合误触不影响正常局',fault=>{
 const notify=vi.fn(),record=vi.fn(),games=new GameRegistry(record,notify)
 games.register({id:'broken',name:'测试棋',columns:2,help:'点一格',start(){
   let moved=false
   return {
     move(){moved=true;if(fault==='落子异常')throw Error('内部异常')},
     view(){
       if(moved&&fault==='读盘异常')throw Error('内部异常')
       const cells=!moved?['','']:fault==='格式错误'?[]:['','','']
       return {cells,status:'进行中'}
     }
   }
 }})
 games.start('broken')
 const before=games.state()!
 notify.mockClear()
 expect(()=>games.move(0,before.version-1,before.session)).toThrow('请核对棋盘')
 expect(games.state()).toEqual(before)
 expect(notify).not.toHaveBeenCalled()
 expect(()=>games.move(0,before.version,before.session)).toThrow('小游戏运行异常')
 expect(games.state()).toBeUndefined()
 expect(notify).toHaveBeenCalledOnce()
 expect(record).not.toHaveBeenCalled()
 games.start('three')
 expect(games.playing).toBe(true)
})
it('小游戏重开返回无效棋盘时清掉上局，通知大厅且不重复结算',()=>{
 const notify=vi.fn(),record=vi.fn(),games=new GameRegistry(record,notify)
 let next=false
 games.register({id:'once',name:'一局棋',columns:2,help:'点一格',start(){
   return {move(){next=true},view:()=>({status:'测试',cells:['',''],result:next?'胜':undefined})}
 }})
 games.start('once')
 games.move(0,1,games.state()!.session)
 expect(games.state()?.result).toBe('胜')
 notify.mockClear()
 expect(()=>games.start('once')).toThrow('小游戏开局失败')
 expect(games.state()).toBeUndefined()
 expect(notify).toHaveBeenCalledOnce()
 expect(record).toHaveBeenCalledOnce()
})
it('棋类灵感不自动开局，主动选择后可结算，轻分享冷却、即时勿扰和模型限权',async()=>{
 const {s,w,call}=await setup()
 const queue=vi.fn()
 s.host!.pushDeferred=queue
 vi.useFakeTimers()
 vi.setSystemTime(new Date('2026-12-29T03:00:00Z'))
 const config={enabled:true,qq:false,cinema:false,games:true,share:true}
 await w.panel('rhythm',{value:config})
 await w.panel('interests',{op:'pin',kind:'game',label:'五子棋'})
 vi.advanceTimersByTime(720000)
 expect(queue).toHaveBeenCalledOnce()
 expect(queue.mock.calls[0][0].render()).toContain('五子棋')
 expect(s.arcade.activity).toBeUndefined()
 queue.mockClear()
 await call('open',{},'arcade')
 await call('arcade',{do:'solo',game:'gomoku'})
 expect(await w.panel('arcade',{op:'state'})).toMatchObject({petSolo:true})
 expect((await w.panel('state') as any).activity).toContain('五子棋')
 await call('arcade',{do:'resign'})
 expect(s.store.footprint.list({}).items.some(i=>i.title.includes('五子棋'))).toBe(true)
 expect(queue).toHaveBeenCalledOnce()
 expect(queue.mock.calls[0][0].render()).toContain('一局结束')
 s.rhythm!.share('collect','云朵')
 expect(queue).toHaveBeenCalledOnce()
 await w.panel('rhythm',{value:{...config,quiet:true}})
 expect(queue.mock.calls[0][0].render()).toBeNull()
 expect((await call('cowatch',{on:true})).ok).toBe(false)
 expect(s.rhythm!.tick(Date.now()+7200000)).toBeUndefined()
})

it('本地刷刷空库按偏好或精选接着放，回执说明实际频道和回退原因',async()=>{
 const {s,call,open}=await setup()
 const read=vi.spyOn(s.reader,'read').mockResolvedValue({items:[{bvid:'BV1234567890',title:'猫咪',duration:'0:20'}]} as never)
 await open('cinema')
 const reels=()=>call('cinema',{do:'reels',source:'local'})
 expect(await reels()).toMatchObject({ok:true,channel:'B 站 · 精选',hint:expect.stringContaining('本地')})
 expect(read).not.toHaveBeenCalled()
 s.rhythm!.interests.panel({op:'pin',kind:'video',label:'小猫'})
 expect(await reels()).toMatchObject({ok:true,channel:'B 站 · 小猫 竖屏',title:'猫咪',hint:expect.stringContaining('本地')})
 expect(read).toHaveBeenCalledOnce()
})
it('访客搜索不可用时自动切精选，空库无登录也能翻页，停止后不留旧的播放状态',async()=>{
 const {s,call,open}=await setup()
 vi.spyOn(s.reader,'read').mockRejectedValue(Error('搜索需要验证'))
 await open('cinema')
 const r=await call('cinema',{do:'reels',q:'风景'})
 expect(r.channel).toContain('精选')
 expect((await call('cinema',{do:'next'})).title).not.toBe(r.title)
 expect(await call('cinema',{do:'stop'})).toEqual({ok:true})
 expect(s.cinema.reel).toBeUndefined()
})
