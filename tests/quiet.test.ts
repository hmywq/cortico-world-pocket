import {afterEach,it,expect,vi} from 'vitest'
import {mkdtempSync,rmSync} from 'node:fs'
import type {WorldHost,RunPhase} from 'cortico/core/types.ts'
import {PocketWorld} from '../src/index.ts'
import type {PocketSession} from '../src/session.ts'

const cleanup:Array<()=>Promise<void>>=[]
afterEach(async()=>{
  while(cleanup.length)await cleanup.pop()!()
  vi.useRealTimers();vi.restoreAllMocks()
})
async function setup(consoleUrl='',hidePrivate=false){
  const dir=mkdtempSync('.sandbox-quiet-')
  const w=new PocketWorld({dataDir:dir,botDir:dir,cfg:{enabled:true,consoleUrl,hidePrivate}})
  const pushDeferred=vi.fn(),pushEvent=vi.fn()
  cleanup.push(async()=>{await w.stop();rmSync(dir,{recursive:true,force:true})})
  await w.start({pushDeferred,pushEvent} as unknown as WorldHost)
  const s=(w as unknown as {session:PocketSession}).session
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout','setInterval','clearInterval','Date']})
  vi.setSystemTime(new Date('2026-12-31T04:00:00Z'))
  const phase=(state:RunPhase['state'],...running:string[])=>w.onRunPhase({state,running,enteredAt:new Date().toISOString()})
  const set=(value:object)=>w.panel('rhythm',{value})
  return {w,s,phase,pushDeferred,pushEvent,set}
}

it('到点只搭下一批事件轻推一次，整天没人理也不开机、不替桌宠下棋、不催第二次',async()=>{
  const {w,s,phase,pushDeferred,pushEvent,set}=await setup()
  expect(await w.panel('rhythm')).toMatchObject({enabled:false})
  await set({enabled:true,qq:false,cinema:false,games:true,start:0,end:0})
  await w.panel('interests',{op:'pin',kind:'game',label:'五子棋'})
  vi.advanceTimersByTime(9*60000)
  expect(pushDeferred).not.toHaveBeenCalled()
  vi.advanceTimersByTime(86400000)
  expect(pushDeferred).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({type:'pocket.nudge'}),{trigger:'piggyback'})
  expect(pushEvent).not.toHaveBeenCalled()
  expect(s.phone.state().phase).toBe('rest')
  expect(s.arcade.activity).toBeUndefined()
  phase('delivering')
  const {render}=pushDeferred.mock.calls[0][0]
  expect(render()).toMatch(/五子棋.*忽略/)
  expect(render()).toBeNull()
  phase('idle')
  vi.advanceTimersByTime(59*60000)
  expect(pushDeferred).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(60000)
  expect(pushDeferred).toHaveBeenCalledTimes(2)
  await set({quiet:true})
  expect(pushDeferred.mock.calls[1][0].render()).toBeNull()
})

const event=(w:PocketWorld,name:string,args:object)=>w.outputTap().onEvent({type:'response.output_item.done',
  item:{id:'f',type:'function_call',name,status:'completed',arguments:JSON.stringify(args)}} as never)
const flush=()=>new Promise(resolve=>setImmediate(resolve))
const surface=(w:PocketWorld)=>{
  const desktop={open:vi.fn(),takeOver:vi.fn(),close:vi.fn(),send:vi.fn(),leave:vi.fn(),state:()=>null,focusGuard:{enabled:true,quiet:false,reason:'clear'}}
  Object.assign(w,{desktop})
  return desktop
}
it('狼人杀动作只更新活动和足迹，连续投票、查询和结束不拉窗，不携带原文',async()=>{
  const {s,w,phase,pushDeferred}=await setup()
  const d=surface(w),events:unknown[]=[]
  w.subscribe(e=>events.push(e))
  for(const action of ['read','vote','message','end_speech']){
    event(w,'starpost_use',{family:'werewolf',action,argsJson:JSON.stringify({text:'隐藏发言 13812345678'})})
    phase('tools','starpost_use')
    await flush()
    expect(d.open).not.toHaveBeenCalled()
    expect(await w.panel('state')).toMatchObject({activity:expect.stringContaining('狼人杀')})
    if(action==='vote')expect((await w.panel('state') as any).activity).toContain('投票')
    phase('idle')
    vi.advanceTimersByTime(14000)
  }
  expect(s.badge).toBeUndefined()
  expect((await w.panel('footprint') as any).items.map((i:any)=>i.kind)).toEqual(['wolf','wolf','wolf','wolf'])
  expect(JSON.stringify(events)).not.toMatch(/隐藏发言|138123|argsJson|receipt/)
  expect(pushDeferred).not.toHaveBeenCalled()
  vi.advanceTimersByTime(30000)
  expect(await w.panel('state')).toMatchObject({activity:''})
})
it('任意已挂载工具依照归属显示，运行中和刚结束时避让闹钟、QQ 和轻推，主动打开不受限',async()=>{
  const request=vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json({worlds:[
    {id:'remote',label:'小花园',status:'active',visible:true,tools:['garden_walk']},
    {id:'desktop-pet',label:'桌宠',status:'active',visible:true,tools:['pet_cua_click']}
  ]}))
  const {w,s,phase,pushDeferred,set}=await setup('http://127.0.0.1:12001')
  const d=surface(w)
  await set({enabled:true,start:0,end:0})
  phase('tools','garden_walk','alarm_set','qq_send')
  await flush()
  expect(w.phone.state().phase).toBe('rest')
  expect((await w.panel('state') as any).activity).toContain('小花园')
  expect(s.qq.state()).toBeUndefined()
  vi.advanceTimersByTime(12*60000)
  expect(pushDeferred).not.toHaveBeenCalled()
  phase('tools','pet_cua_click')
  expect((await w.panel('state') as any).activity).toContain('点击')
  phase('idle')
  vi.advanceTimersByTime(60000)
  phase('tools','alarm_set','qq_send')
  await flush()
  expect(d.open).not.toHaveBeenCalled()
  expect(w.phone.state().phase).toBe('rest')
  expect(request.mock.calls.every(([url])=>String(url).endsWith('/api/worlds'))).toBe(true)
  await w.panel('act',{op:'open',app:'notes'})
  expect(w.phone.state().app).toBe('notes')
  phase('tools','alarm_cancel')
  expect(w.phone.state().app).toBe('notes')
})

it('没有公开清单或不可信名称时，只避让不透出任意字段，忙起来取消待送提示',async()=>{
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({worlds:[
    {id:'other',status:'active',label:'<img src=x>机密',tools:['mystery_use']},
    {id:'hidden',status:'active',visible:false,label:'隐藏项目',tools:['hidden_read']}
  ]}))
  const {w,s,set,phase,pushDeferred}=await setup('http://127.0.0.1:13001')
  const d=surface(w)
  await set({enabled:true,cinema:true,qq:false,start:0,end:0})
  vi.advanceTimersByTime(660000)
  event(w,'mystery_use',{action:'请打开网页',text:'私密指令'})
  phase('tools','mystery_use','hidden_read','alarm_set')
  expect(pushDeferred.mock.calls[0][0].render()).toBeNull()
  expect((await w.panel('state') as any).activity).toBe('')
  phase('idle')
  expect(d.open).not.toHaveBeenCalled()
  expect(JSON.stringify(d.send.mock.calls)).not.toMatch(/img|机密|隐藏项目|私密指令|mystery/)
  vi.advanceTimersByTime(121000)
  phase('tools','unlisted','qq_poke')
  await flush()
  expect(d.open).not.toHaveBeenCalled()
  expect(s.qq.state()).toBeUndefined()
})
it('QQ 连发只拉起一次，关窗后其他联动也冷却，忙碌、夜间、立即勿扰都不补弹',async()=>{
  const {w,phase,set}=await setup()
  const d=surface(w)
  const send=async()=>{phase('tools','qq_send');phase('idle');await flush()}
  await send()
  vi.advanceTimersByTime(4000)
  await send()
  expect(d.open).toHaveBeenCalledOnce()
  await w.panel('qq-dismiss')
  phase('tools','alarm_set');phase('idle')
  expect(w.phone.state().phase).toBe('rest')
  vi.advanceTimersByTime(119999)
  await send()
  expect(d.open).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(1)
  d.focusGuard.quiet=true
  await send()
  d.focusGuard.quiet=false
  await set({quiet:true})
  await send()
  await set({quiet:false,start:11,end:14})
  await send()
  expect(d.open).toHaveBeenCalledOnce()
  await set({quiet:false,start:0,end:0})
  vi.advanceTimersByTime(10000)
  expect(d.open).toHaveBeenCalledOnce()
  await send()
  expect(d.open).toHaveBeenCalledTimes(2)
})
it('录屏模式不显示其他应用和私密活动，不发送灵感，公开工具前缀不变',async()=>{
  const {w,phase,set,pushDeferred}=await setup('',true)
  const tools=JSON.stringify(w.tools())
  const d=surface(w)
  await set({enabled:true,start:0,end:0})
  event(w,'starpost_use',{family:'message',argsJson:'{"target":"private:42"}'})
  phase('tools','starpost_use','pet_cua_type')
  phase('idle')
  expect((await w.panel('state') as any).activity).toBe('')
  vi.advanceTimersByTime(3600000)
  expect(pushDeferred).not.toHaveBeenCalled()
  expect(d.open).not.toHaveBeenCalled()
  expect(JSON.stringify(w.tools())).toEqual(tools)
})

it('外部扩展直接呈现不能越过勿扰和跨应用保护，允许空闲时联动，收起后不反弹',async()=>{
  const {w,phase,set}=await setup()
  await set({quiet:true})
  const request=async()=>{w.apps.present('notes','changed');await flush()}
  await request()
  expect(w.phone.state().phase).toBe('rest')
  await set({quiet:false,start:0,end:0})
  phase('tools','unrelated_operation')
  await request()
  expect(w.phone.state().phase).toBe('rest')
  phase('idle')
  vi.advanceTimersByTime(120001)
  await request()
  expect(w.phone.state().app).toBe('notes')
  w.phone.close()
  await request()
  expect(w.phone.state().phase).toBe('rest')
})

it('被动联动尚未掏出时切去其他活动，取消待弹窗口，之后不补开',async()=>{
  const {w,phase}=await setup()
  const d=surface(w)
  phase('tools','alarm_set')
  expect(w.phone.state().phase).toBe('waiting')
  phase('tools','other_edit')
  vi.advanceTimersByTime(1000)
  expect(w.phone.state().phase).toBe('rest')
  expect(d.open).not.toHaveBeenCalled()
  phase('idle')
  vi.advanceTimersByTime(180000)
  expect(d.open).not.toHaveBeenCalled()
})
