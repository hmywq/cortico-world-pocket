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
  const rpc=vi.fn(async (u:string)=>Response.json(u.endsWith('/list')?{alarms:[row],timezone:'Asia/Shanghai'}:{nodes:[{path:'心愿.md',type:'file'},{path:'.env',type:'file'}]}))
  const n=new Native('http://127.0.0.1:27090',dir,rpc)
  expect((await n.alarms()).items[0].verified).toBe(false)
  writeFileSync(join(dir,'alarms.json'),JSON.stringify({next:2,alarms:[row]}))
  expect((await n.alarms()).items[0].verified).toBe(true)
  row.at++
  expect((await n.alarms()).items[0].verified).toBe(false)
  expect((await n.memory()).items).toEqual(['心愿.md'])
  await expect(n.memory('../私密.md')).rejects.toThrow()
  expect(()=>new Native('https://example.org',dir)).toThrow()
 }finally{rmSync(dir,{recursive:true})}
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
  tick(['alarm_set']); expect(w.phone.state().app).toBe('clock')
  tick(['write_file']);expect(w.phone.state().app).toBe('clock')
  await w.panel('catalog',{op:'install',id:'memory',on:true})
  tick([]);tick(['write_file']);expect(w.phone.state().app).toBe('memory')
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
