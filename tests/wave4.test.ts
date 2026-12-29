import {afterEach,expect,it,vi} from 'vitest'
import {mkdtempSync,rmSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomInt} from 'node:crypto'
import type {WorldHost} from 'cortico/core/types.ts'
import type {PocketSession} from '../src/session.ts'
import {PocketWorld} from '../src/index.ts'
import {Native} from '../src/native.ts'
import {readAxes} from '../src/companion.ts'
import {advance,robot,start,type Game,type Board,type Action} from '../src/board.ts'

const clean:Array<()=>Promise<void>>=[]
const hub=globalThis as Record<symbol,unknown>
const key=Symbol.for('cortico.worlds.emotionMemory.v1')
const original=hub[key]
const sample={enabled:true,axes_meta:['valence','calmness','hurt','anger','energy','social_drive']
  .map((key,i)=>({key,value:18+i*10,private:'不传给手机'})),speakers:['模拟账号'],memories:['不显示正文']}
afterEach(async()=>{
  vi.useRealTimers()
  for(const close of clean.splice(0))await close()
  vi.restoreAllMocks()
  if(original===undefined)delete hub[key];else hub[key]=original
})
async function setup(hidePrivate=false){
  const root=resolve(mkdtempSync('.sandbox-wave4-'))
  const w=new PocketWorld({botDir:root,dataDir:root,cfg:{enabled:true,consoleUrl:'',hidePrivate}})
  const pushEvent=vi.fn(),request=vi.fn()
  const boot=(host={})=>w.start({pushEvent,cognition:{request},...host} as unknown as WorldHost)
  await boot()
  clean.push(async()=>{await w.stop();rmSync(root,{recursive:true,force:true})})
  const s=(w as unknown as {session:PocketSession}).session
  const focus=(op:string,arg={})=>w.panel('companion',{op,...arg}) as ReturnType<typeof s.companion.panel>
  const games=(op='state',arg={})=>w.panel('arcade',{op,...arg}) as ReturnType<typeof s.arcade.panel>
  const act=async(action:Action,d=games())=>{
    const {session,board}=await d
    return games('act',{action,session,version:board!.version})
  }
  const foot=()=>s.store.footprint.list({}).items
  const quiet=()=>{expect(pushEvent).not.toHaveBeenCalled();expect(request).not.toHaveBeenCalled();expect(s.frameCount).toBe(0)}
  return {w,s,boot,focus,games,act,foot,quiet}
}
it('旧书房扩展可沿用预留入口，注销后还原内置书房；游戏不向模型暴露联机动作',async()=>{
 const {w}=await setup()
 const unregister=w.apps.register({id:'study',name:'旧书房',icon:'image',actions:[],render:()=>({title:'本地',text:'摘要'}),run(){}})
 expect(w.apps.list().filter(a=>a.id==='study')).toMatchObject([{name:'旧书房',plugin:true}])
 unregister()
 expect(w.apps.builtin('study')?.name).toBe('口袋书房')
 const reply=await w.tools()[0].handler({op:'host',app:'arcade'},{} as never)
 expect(reply).toMatchObject({failed:true})
 expect(w.tools().map(t=>t.name)).toEqual(['pocket_use'])
})
it('番茄钟支持自定义、暂停与重启恢复，关闭手机后准时完成，只记一次且不改变旧数据',async()=>{
 const {w,boot,focus,foot,quiet}=await setup()
 await w.panel('act',{op:'save',rev:0,requestId:'saved',text:'旧版便签'})
 const state=await w.panel('state') as {rev:number}
 vi.useFakeTimers()
 await expect(focus('start',{mode:'pomodoro',minutes:181})).rejects.toThrow()
 await focus('start',{mode:'pomodoro',minutes:2})
 await expect(focus('free')).rejects.toThrow()
 await vi.advanceTimersByTimeAsync(15000)
 await focus('pause')
 await vi.advanceTimersByTimeAsync(200000)
 expect((await focus('state')).focus).toMatchObject({paused:true,spent:15000})
 await focus('resume')
 await w.stop();await boot()
 await vi.advanceTimersByTimeAsync(104999)
 expect(foot().some(i=>i.kind==='focus')).toBe(false)
 await vi.advanceTimersByTimeAsync(1)
 expect(foot()[0].title).toBe('番茄钟 · 2 分钟')
 await w.stop();await boot()
 expect(foot().filter(i=>i.kind==='focus')).toHaveLength(1)
 expect(await w.panel('notes')).toMatchObject({rev:state.rev,items:[{text:'旧版便签'}]})
 quiet()
})
it('离线到期的番茄钟重启后只结算一次，同时触发情绪和轻分享',async()=>{
 const {w,s,boot,focus,foot}=await setup()
 const applyLifeEvent=vi.fn(),pushDeferred=vi.fn()
 hub[key]={applyLifeEvent}
 vi.spyOn(s.native,'emotion').mockResolvedValue(sample)
 vi.useFakeTimers({toFake:['Date']})
 await w.panel('rhythm',{value:{share:true,start:0,end:0}})
 await focus('start',{mode:'pomodoro',minutes:1})
 await w.stop()
 vi.setSystemTime(Date.now()+90000)
 await boot({pushDeferred})
 expect((await focus('state')).focus).toBeUndefined()
 expect(foot().filter(i=>i.kind==='focus')).toMatchObject([{title:'番茄钟 · 1 分钟'}])
 expect(applyLifeEvent.mock.calls.map(c=>c[0])).toEqual(['digital_focus_companion'])
 expect(pushDeferred).toHaveBeenCalledWith(expect.objectContaining({type:'pocket.share'}),{trigger:'debounce'})
 expect(pushDeferred.mock.calls[0][0].render()).toContain('专注完成。资料「番茄钟 · 1 分钟」')
 await w.stop();await boot({pushDeferred})
 expect(foot().filter(i=>i.kind==='focus')).toHaveLength(1)
 expect(applyLifeEvent).toHaveBeenCalledOnce()
 expect(pushDeferred).toHaveBeenCalledOnce()
})
it('自由专注与组件开关独立持久化，取消不计分，未装情绪引擎保持本地可用',async()=>{
 const {w,boot,focus,foot,quiet,games,act}=await setup()
 expect(await w.panel('mood')).toEqual({})
 await focus('free');await focus('cancel')
 expect(foot()).toHaveLength(0)
 vi.useFakeTimers()
 await focus('free')
 await vi.advanceTimersByTimeAsync(32000)
 expect((await focus('finish')).summary).toBe('自由专注 · 32 秒')
 await focus('settings',{key:'bubble',on:false})
 await focus('settings',{key:'widget',on:false})
 await w.stop();await boot()
 expect((await focus('state')).prefs).toMatchObject({widget:false,bubble:false})
 expect((await focus('state')).count).toBe(1)
 await games('solo',{game:'four'})
 await act({op:'resign'})
 expect(await focus('state')).toMatchObject({count:2,game:false,focusSummary:'自由专注 · 32 秒',summary:'四子棋 · 单机 · 负'})
 quiet()
})
it('只读已激活的 1.7 面板，严格投影六轴，异常、缺轴、重复及关闭均回退',async()=>{
 const signal=new AbortController().signal
 let status='inactive'
 const fetcher=vi.fn(async(url:string)=>Response.json(url.endsWith('worlds')?
   {worlds:[{id:'emotion-memory',status}]}:sample))
 const native=new Native('http://127.0.0.1:18801','',fetcher)
 expect(await native.emotion(signal)).toBeUndefined()
 expect(fetcher).toHaveBeenCalledTimes(1)
 status='active'
 expect(readAxes(await native.emotion(signal))).toEqual([18,28,38,48,58,68])
 expect(fetcher.mock.calls.at(-1)![0]).toMatch(/world:emotion-memory\/panels\/console\/state$/)
 expect(readAxes({...sample,enabled:false})).toBeUndefined()
 expect(readAxes({...sample,axes_meta:sample.axes_meta.slice(1)})).toBeUndefined()
 expect(readAxes({...sample,axes_meta:Array(6).fill(sample.axes_meta[0])})).toBeUndefined()
 fetcher.mockRejectedValueOnce(Error('offline'))
 expect(await native.emotion(signal)).toBeUndefined()
})
it('只分享分类，同类一分钟去重，无账号、网址或标题；录屏隐私、开关、宿主停止可阻断',async()=>{
 const applyLifeEvent=vi.fn()
 hub[key]={applyLifeEvent}
 const {s,w,focus,quiet}=await setup()
 vi.spyOn(s.native,'emotion').mockResolvedValue(sample)
 expect(await w.panel('mood')).toEqual({axes:[18,28,38,48,58,68]})
 for(const kind of ['music','browser','focus','game','video','notes','memory','qq','music'] as const)
   s.record(kind,'https://example.org/私密正文/7891234')
 await Promise.resolve()
 expect(applyLifeEvent.mock.calls.map(a=>a[0])).toEqual(['digital_listening','digital_open_read','digital_focus_companion','digital_game_companion','digital_video'])
 expect(JSON.stringify(applyLifeEvent.mock.calls)).not.toMatch(/https|7891234|正文|模拟账号/)
 for(const [,reason,deltas,note] of applyLifeEvent.mock.calls){expect(deltas).toEqual([]);expect(reason).toBe(note)}
 await focus('settings',{key:'share',on:false})
 vi.spyOn(s.cinema.room,'seats').mockReturnValue({nick:'主座',partner:'伙伴',seat:undefined})
 await s.companion.share('video')
 expect(applyLifeEvent).toHaveBeenCalledTimes(5)
 await focus('settings',{key:'share',on:true})
 await s.companion.share('video')
 expect(applyLifeEvent.mock.calls.at(-1)![0]).toBe('digital_watch_party')
 const hidden=await setup(true)
 vi.spyOn(hidden.s.native,'emotion').mockResolvedValue(sample)
 await hidden.s.companion.share('game')
 expect(applyLifeEvent).toHaveBeenCalledTimes(6)
 const late=await setup()
 vi.spyOn(late.s.native,'emotion').mockResolvedValue(sample)
 const task=late.s.companion.share('game')
 await late.w.stop();await task
 expect(applyLifeEvent).toHaveBeenCalledTimes(6)
 quiet()
})
const play=(b:Board,cell:number)=>advance(b,b.turn,{op:'move',cell})!
const moves=(game:Game,sequence:number[])=>sequence.reduce(play,start(game))
it('五子棋不跨行，支持斜线；四子棋重力落子，满列无效，满盘可平局',()=>{
 const b=moves('gomoku',[9,22,10,23,11,24,12,27,13])
 expect(b.result).toBeUndefined()
 expect(moves('gomoku',[0,2,12,3,24,4,36,5,48]).line).toHaveLength(5)
 const f=moves('four',[1,1,1,1,1,1])
 expect(f.cells[36]).toBe(1);expect(f.cells[1]).toBe(2)
 expect(play(f,1)).toBeUndefined()
 const draw=[2,3,6,0,1,4,5,6].flatMap((col,i)=>Array(i===2?1:i===7?5:6).fill(col))
 expect(moves('four',draw)).toMatchObject({moves:42,result:0,version:43,line:[]})
})
it.each(['gomoku','four'] as const)('%s 本地对手先取胜再封堵，旧指令失效，认输重赛换先手',async game=>{
 const attack=game==='four'?[0,1,0,1,0,2]:[0,12,1,14,2,16,3,18]
 expect(robot(moves(game,attack))).toBe(game==='four'?0:4)
 expect(robot(moves(game,[...attack,game==='four'?6:99]))).toBe(game==='four'?0:4)
 const {games,act,foot,quiet}=await setup()
 vi.useFakeTimers()
 const d=await games('solo',{game})
 await act({op:'move',cell:0})
 await expect(act({op:'move',cell:2},Promise.resolve(d))).rejects.toThrow()
 await expect(act({op:'move',cell:1})).rejects.toThrow()
 await vi.advanceTimersByTimeAsync(400)
 expect((await games()).board?.moves).toBe(2)
 await act({op:'resign'})
 expect(foot()[0].title).toContain('单机 · 负')
 await act({op:'again'})
 await vi.advanceTimersByTimeAsync(400)
 expect((await games()).board).toMatchObject({round:2,moves:1,turn:1})
 await games('leave')
 expect((await games()).mode).toBe('idle')
 quiet()
})
it.each(['gomoku','four'] as const)('%s 两个独立世界回环实连，拒绝越权，双方结算、重赛和掉线回退',async game=>{
 const a=await setup(),b=await setup()
 const {code}=await a.games('host',{game})
 expect(code).toMatch(/^\d+-[a-f0-9]{32}$/)
 await expect(b.games('join',{code:code!.slice(0,-1)+(code!.endsWith('a')?'b':'a')})).rejects.toThrow()
 await b.games('join',{code})
 await vi.waitFor(async()=>expect((await b.games()).mode).toBe('online'))
 expect((await a.games()).code).toBeUndefined()
 await expect(b.act({op:'move',cell:2})).rejects.toThrow()
 const startState=await a.games()
 await expect(a.games('act',{session:startState.session,version:1,action:{op:'move',cell:1,extra:'无关'}})).rejects.toThrow()
 const row=game==='four'?[0,1,0,1,0,1,0]:[0,11,1,12,2,13,3,14,4]
 for(const [i,cell] of row.entries()){
   await (i%2?b:a).act({op:'move',cell})
   await vi.waitFor(async()=>{
     const host=(await a.games()).board
     expect(host?.moves).toBe(i+1)
     expect((await b.games()).board).toEqual(host)
   },{interval:5})
 }
 expect(a.foot()[0].title).toContain('联机 · 胜')
 expect(b.foot()[0].title).toContain('联机 · 负')
 await b.act({op:'again'})
 await vi.waitFor(async()=>expect((await a.games()).board?.again).toBe(2))
 await a.act({op:'again'})
 await vi.waitFor(async()=>expect((await b.games()).board).toMatchObject({turn:2,round:2,moves:0}))
 await a.w.stop()
 await vi.waitFor(async()=>expect((await b.games()).mode).toBe('lost'))
 await expect(b.act({op:'move',cell:0})).rejects.toThrow()
 expect(b.foot()).toHaveLength(1)
 a.quiet();b.quiet()
})
it('舞台未连接给出明确提示，其他配对失败只显示安全提示并可再开局',async()=>{
 const {s,games}=await setup()
 vi.spyOn(s.native,'stage').mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error('内部详情'))
 const stage=()=>games('stage',{game:'four'})
 const failed='配对未完成，请核对配对码或舞台主副位'
 await expect(stage()).rejects.toThrow('请先连接双宠舞台')
 await expect(stage()).rejects.toThrow(failed)
 await expect(games('join',{code:'bad'})).rejects.toThrow(failed)
 expect((await games('solo',{game:'four'})).mode).toBe('solo')
})
it('舞台按主副位自动入局，停用游戏释放联机，不在事件流公开配对码',async()=>{
 const a=await setup(),b=await setup(),stagePort=randomInt(30000,60000)
 vi.spyOn(a.s.native,'stage').mockResolvedValue({role:'host',stagePort})
 vi.spyOn(b.s.native,'stage').mockResolvedValue({role:'guest',stagePort})
 const events:any[]=[]
 a.w.subscribe(e=>events.push(e))
 expect((await a.games('stage',{game:'four'})).code).toBeUndefined()
 await b.games('stage',{game:'gomoku'})
 await vi.waitFor(async()=>expect((await b.games()).board?.game).toBe('four'))
 expect(events.filter(e=>e.type==='arcade')).toEqual([{type:'arcade'},{type:'arcade'}])
 await a.w.panel('catalog',{op:'install',id:'arcade',on:false})
 await expect(a.games()).rejects.toThrow()
 await vi.waitFor(async()=>expect((await b.games()).mode).toBe('lost'))
})
