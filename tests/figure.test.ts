// @vitest-environment jsdom
import {test,vi,expect} from 'vitest'
import {attachBody} from '../integrations/figure-shared/companion.js'
import {createPhone,profileFor} from '../integrations/figure-shared/pocket-prop.js'

test('第三方 API 2 最小只读对象能接入气泡，保留原方法并清理资源',async()=>{
 vi.useFakeTimers()
 const root=document.createElement('div')
 const draw=vi.fn()
 try{
   const factory=()=>Object.freeze({step:draw,do:()=>true,layout:()=>({mode:'idle',x:114,bubble:{x:114,y:55}})})
   const body=await attachBody('custom-one',new URL('https://example.org/'),{host:{root,bounds:()=>({W:300,H:300})},kit:{}},factory,undefined)
   body.set({status:'alarm'});vi.advanceTimersByTime(350)
   expect(root.textContent).toContain('掏出手机')
   vi.advanceTimersByTime(260);body.step(.02,true)
   expect(draw).toHaveBeenCalledOnce()
   expect(root.textContent).toContain('正在操作 · 闹钟')
   body.do('pocketoff');expect(root.textContent).toContain('收起手机')
   vi.advanceTimersByTime(200)
   expect((root.firstChild as HTMLElement).hidden).toBe(true)
   body.dispose()
   expect(root.children.length).toBe(0)
   expect(vi.getTimerCount()).toBe(0)
 }finally{vi.useRealTimers()}
})
test('星璃伴随层接收原生状态，抑制漫游，按下瞬收后恢复',async()=>{
 vi.useFakeTimers()
 vi.stubGlobal('matchMedia',()=>({matches:true}))
 const root=document.createElement('div')
 try{
   const set=vi.fn()
   const kit={createBody:()=>({step:vi.fn(),do:()=>true,set,words:[],pointer:vi.fn(),layout:()=>({mode:'idle',facing:1}),toStage:()=>({x:135,y:166})})}
   const body=await attachBody('xingli','',{host:{root,bounds:()=>({W:320,H:320,S:1})},kit},()=>({draw:vi.fn()}),undefined)
   body.set({status:'write'})
   vi.advanceTimersByTime(620)
   expect(root.textContent).toContain('便签')
   expect(set).toHaveBeenCalledWith({still:true})
   body.pointer('down',{x:110,y:121})
   expect((root.firstChild as HTMLElement).hidden).toBe(true)
   expect(set).toHaveBeenLastCalledWith({still:false})
   expect(body.words).toEqual(['pocket','pocketoff'])
   body.dispose()
   expect(vi.getTimerCount()).toBe(0)
 }finally{vi.useRealTimers();vi.unstubAllGlobals()}
})
test('Gemini 复用实际横握帧，打开时对准双手，拖动立即恢复原绘制',async()=>{
 vi.useFakeTimers()
 const root=document.createElement('div')
 const g=document.createElementNS('http://www.w3.org/2000/svg','g')
 root.append(g)
 let t=0
 const kit={createBody:(_host:unknown,o:any)=>({
   step:(dt:number)=>o.figure.draw(g,{}, {t:t+=dt,mode:'idle'}),
   layout:()=>({mode:'idle'}),do:()=>true,words:['work','action-058'],pointer:vi.fn()
 })}
 const original=vi.fn()
 const factory=(base:unknown,opts:any)=>opts.kit.createBody(opts.host,{figure:{draw:original}})
 try{
  const body=await attachBody('gemini-pet',new URL('https://example.org/'),{kit,host:{root}},factory,undefined)
  body.do('pocket')
  vi.advanceTimersByTime(630)
  body.step(.1,true)
  expect(g.querySelector('image')?.getAttribute('href')).toMatch(/anim\/action-058\/f_00[23]\d.webp/)
  expect(body.words).toContain('work')
  expect(body.words).toContain('pocketoff')
  body.pointer('down',{})
  body.step(.1,true)
  expect(g.querySelector('[data-pocket]')?.getAttribute('display')).toBe('none')
  expect(original).toHaveBeenCalled()
  body.dispose()
  expect(vi.getTimerCount()).toBe(0)
 }finally{vi.useRealTimers()}
})
test('五个注册项和自动收起、睡眠、隐藏、超时',()=>{
 vi.useFakeTimers()
 try{
   expect(profileFor('gemini-pet').kind).toBe('frames')
   for(const id of ['coo','whale','kitten'])expect(profileFor(id).kind).toBe('bubble')
   expect(profileFor('constructor').kind).toBe('bubble')
   const p=createPhone(()=>{})
   p.open('notes');vi.advanceTimersByTime(91000)
   expect(p.state().phase).toBe('rest')
   p.pose('walk');p.open('clock');vi.advanceTimersByTime(15000)
   expect(p.state().phase).toBe('rest')
   for(const mode of ['sleep','hidden','air']){
     p.pose('idle');p.open('notes');vi.advanceTimersByTime(615);p.pose(mode)
     expect(p.state().phase).toBe('rest')
     expect(vi.getTimerCount()).toBe(0)
   }
 }finally{vi.useRealTimers()}
})
