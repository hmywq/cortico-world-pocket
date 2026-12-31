import {it,expect,vi} from 'vitest'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Native, type Alarm} from '../src/native.ts'
import {PocketWorld} from '../src/index.ts'
import type {WorldHost,ToolCallContext} from 'cortico/core/types.ts'

it('列表和落盘逐项核对，原生记忆仅经白名单读取',async()=>{
 const dir=mkdtempSync('.sandbox-bridge-')
 try{
  const row:Alarm={id:'a1',at:200000,setAt:1000,note:'吃饭',daily:false}
  const seen:string[]=[]
  const rpc=vi.fn(async (u:string)=>{
    seen.push(u)
    return Response.json(u.endsWith('/list')?{alarms:[row],timezone:'Asia/Shanghai'}:{nodes:[{path:'心愿.md',type:'file'},{path:'.env',type:'file'}]})
  })
  const n=new Native('http://127.0.0.1:27090',dir,rpc)
  expect((await n.alarms()).items[0].verified).toBe(false)
  expect(seen[0]).toBe('http://127.0.0.1:27090/api/webui/providers/world:desktop-pet/panels/alarms/list')
  writeFileSync(join(dir,'alarms.json'),JSON.stringify({next:2,alarms:[row]}))
  expect((await n.alarms()).items[0].verified).toBe(true)
  row.at++
  expect((await n.alarms()).items[0].verified).toBe(false)
  const fallbackUrls:string[]=[]
  const legacyRpc=vi.fn(async (u:string)=>{
    fallbackUrls.push(u)
    if(u.includes('world:desktop-pet'))return new Response('{"error":"没有这个 provider: world:desktop-pet"}',{status:404})
    return Response.json({alarms:[row],timezone:'Asia/Shanghai'})
  })
  const legacy=new Native('http://127.0.0.1:27090',dir,legacyRpc)
  expect((await legacy.alarms()).items).toHaveLength(1)
  expect(fallbackUrls).toEqual([
    'http://127.0.0.1:27090/api/webui/providers/world:desktop-pet/panels/alarms/list',
    'http://127.0.0.1:27090/api/webui/providers/world:coopanion/panels/alarms/list'
  ])
  expect((await n.memory()).items).toEqual(['心愿.md'])
  await expect(n.memory('../私密.md')).rejects.toThrow()
  expect(()=>new Native('https://example.org',dir)).toThrow()
 }finally{rmSync(dir,{recursive:true})}
})
it('只有真实的 HTTP 404 能触发旧版闹钟回退',async()=>{
 const origin='http://127.0.0.1:27090'
 for(const status of [401,500]){
  const seen:string[]=[]
  const rpc=vi.fn(async(u:string)=>{seen.push(u);return new Response('{"error":"panel unavailable"}',{status})})
  const n=new Native(origin,'.',rpc)
  await expect(n.alarms()).rejects.toThrow('状态 '+status)
  expect(seen).toEqual([origin+'/api/webui/providers/world:desktop-pet/panels/alarms/list'])
 }
 const offline=vi.fn(async()=>{throw Error('网络错误，状态 404')})
 await expect(new Native(origin,'.',offline).alarms()).rejects.toThrow('网络错误')
 expect(offline).toHaveBeenCalledTimes(1)
})
it('原生设置、改时和取消后只读回查，失败时不沿用旧列表',async()=>{
 const dir=mkdtempSync('.sandbox-clock-')
 const consoleUrl='http://127.0.0.1:27090'
 const world=new PocketWorld({dataDir:dir,botDir:dir,cfg:{enabled:true,consoleUrl}})
 const first:Alarm={id:'a1',at:Date.now()+600000,setAt:Date.now(),note:'出门',daily:false}
 const later={...first,id:'a2',at:first.at+600000,daily:true,clock:'08:30'}
 let alarms:Alarm[]=[]
 let unavailable=false
 const events:Record<string,unknown>[]=[]
 const fetcher=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>unavailable?new Response(null,{status:503}):Response.json({timezone:'Asia/Shanghai',alarms}))
 const phase=(...running:string[])=>world.onRunPhase({state:running.length?'tools':'idle',running,enteredAt:'now'})
 const refresh=async(rows:Alarm[],...running:string[])=>{
  const index=events.length
  phase(...running)
  alarms=rows
  writeFileSync(join(dir,'alarms.json'),JSON.stringify({next:3,alarms}))
  phase()
  await vi.waitFor(()=>expect(events).toHaveLength(index+1),{timeout:2000})
  return events[index]
 }
 try{
  await world.start({} as WorldHost)
  await world.panel('rhythm',{value:{start:0,end:0}})
  world.subscribe(event=>{if(event.type==='alarms')events.push(event)})
  expect(await world.panel('alarms')).toMatchObject({items:[]})
  expect(await refresh([first],'alarm_set')).toMatchObject({items:[{...first,verified:true}]})
  expect(await refresh([later],'alarm_set','alarm_cancel')).toMatchObject({items:[{...later,verified:true}]})
  const read=await world.tools()[0].handler({op:'alarms'},{} as ToolCallContext) as {text:string}
  expect(JSON.parse(read.text)).toMatchObject({ok:true,items:[{id:'a2',verified:true}]})
  unavailable=true
  expect(await refresh([],'alarm_cancel')).toMatchObject({nativeUnavailable:true,items:[]})
  const failed=await world.tools()[0].handler({op:'alarms'},{} as ToolCallContext) as {text:string,failed?:boolean}
  expect(failed.failed).toBe(true)
  expect(JSON.parse(failed.text).error).toContain('alarm_list')
  unavailable=false
  expect(await refresh([],'alarm_list')).toMatchObject({items:[]})
  for(const [url,options] of fetcher.mock.calls){
   if(url===consoleUrl+'/api/worlds')continue
   expect(url).toBe(consoleUrl+'/api/webui/providers/world:desktop-pet/panels/alarms/list')
   expect(options).toMatchObject({method:'GET',body:undefined})
  }
 }finally{fetcher.mockRestore();await world.stop();rmSync(dir,{recursive:true})}
})
it('API 6 固定单一工具，启动、原生旁路、停止和重开',async()=>{
 const dir=mkdtempSync('.sandbox-world-')
 const host={} as WorldHost
 const ctx={dataDir:join(dir,'data'),botDir:dir,cfg:{enabled:true,consoleUrl:''}}
 mkdirSync(ctx.dataDir)
 const w=new PocketWorld(ctx)
 try{
  expect(w.tools().map(t=>t.name)).toEqual(['pocket_use'])
  await w.start(host)
  const call=async (op:string,args:Record<string,unknown>={})=>JSON.parse((await w.tools()[0].handler({op,args},{} as ToolCallContext) as {text:string}).text)
  const saved=await call('save',{text:'积分复习',requestId:'a',rev:0})
  expect(saved.rev).toBe(1)
  expect((await call('notes',{q:'积分'})).items).toHaveLength(1)
  expect((await call('memory',{})).ok).toBe(false)
  expect((await call('delete',{id:1,rev:1,requestId:'q'})).ok).toBe(false)
  await expect(w.panel('organize',{op:'archive',rev:1,requestId:'r',confirm:true})).rejects.toThrow('预览')
  await expect(w.panel('write',{path:'记忆.md'})).rejects.toThrow('未开放')
  const loads:unknown[]=[]
  const off=w.subscribe(e=>{if(e.app==='browser'&&e.action==='loading')loads.push(e.params)})
  for(const mode of ['auto','visual'])expect((await call('page',{url:'http://localhost',mode})).ok).toBe(false)
  off()
  expect(loads).toMatchObject([{kind:'page',mode:'auto'},{kind:'page',mode:'visual'}])
  const tick=(running:string[])=>w.onRunPhase({state:'tools',running,enteredAt:'2026-12-27'})
  await w.panel('rhythm',{value:{start:0,end:0}})
  tick(['alarm_set']); expect(w.phone.state().app).toBe('browser')
  tick(['write_file']);expect(w.phone.state().app).toBe('browser')
  tick([]);w.phone.reset()
  const time=vi.spyOn(Date,'now').mockReturnValue(Date.now()+120001)
  await w.panel('catalog',{op:'install',id:'memory',on:true})
  try{tick(['write_file']);expect(w.phone.state().app).toBe('memory')}finally{time.mockRestore()}
  tick(['read_file']);expect(w.phone.state().app).toBe('memory')
  tick([]);w.phone.reset()
  w.outputTap().onEvent({type:'response.output_item.done',item:{type:'function_call',name:'pet_act',arguments:'{"actions":["pocket"]}'}} as never)
  expect(w.phone.state().phase).toBe('waiting')
  await w.tools()[0].handler({op:'open',app:'browser'},{} as ToolCallContext)
  expect(w.phone.state().app).toBe('browser')
  tick(['pet_move_to']);expect(w.phone.state().held).toBe(false)
  tick([])
  await w.stop()
  expect((await call('state',{})).ok).toBe(false)
  await w.start(host)
  expect(await call('state')).toMatchObject({ok:true,phase:'rest',apps:expect.arrayContaining(['notes 便签']),switch:expect.stringMatching(/open.*app/)})
  expect((await call('notes')).rev).toBe(1)
 }finally{await w.stop();rmSync(dir,{recursive:true})}
})
