// @vitest-environment jsdom
import {test,vi,expect} from 'vitest'
import {attachBody} from '../integrations/figure-shared/companion.js'
import {animatePose,apps,createPhone,profileFor} from '../integrations/figure-shared/pocket-prop.js'

async function stage(app:string){
 const base=new URL('https://example.org/packs/gemini-pet-pocket/')
 const root=document.createElement('div')
 const g=document.createElementNS('http://www.w3.org/2000/svg','g')
 root.append(g)
 const lease={id:'one',app,until:Date.now()+15000}
 const layout={x:160,y:260,mode:'idle',face:'neutral',pressing:false,facing:1}
 const set=vi.fn()
 const kit={createBody:(_host:unknown,o:any)=>({
   step:(_dt:number,draw:boolean)=>{if(draw)o.figure.draw(g,{}, {t:Date.now()/1000,mode:layout.mode,face:layout.face})},
   layout:()=>layout,do:()=>true,set,pointer:vi.fn(),shift:vi.fn(),
   place:(x:number,facing:number,y=layout.y)=>Object.assign(layout,{x,y,facing})
 })}
 vi.stubGlobal('fetch',async()=>({ok:true,json:async()=>({...lease})}))
 const body=await attachBody('gemini-pet',base,{kit,host:{root},asset:(name:string)=>new URL(name,base)},
   (_base:unknown,o:any)=>o.kit.createBody(o.host,{figure:{draw:vi.fn()}}),undefined)
 const frame=async(ms:number)=>{
   vi.advanceTimersByTime(ms)
   body.step(ms/1000,true)
   await vi.advanceTimersByTimeAsync(0)
   return g.querySelector('[data-pocket]:not([display])')
 }
 return {body,lease,layout,set,frame}
}

test('QQ、表情和本机信号选用独立图标，掏出后切换横握帧，拒绝未知应用',async()=>{
 vi.useFakeTimers()
 const {body,lease,frame}=await stage('qq')
 try{
   await frame(0)
   expect((await frame(350))?.querySelector('image')?.getAttribute('href')).toContain('action-058/f_0018.webp')
   const icons=new Set()
   for(const [app,name] of [['qq','消息'],['stickers','表情'],['about','本机'],['home','口袋手机']] as const){
     lease.id=lease.app=app
     await frame(850)
     const group=await frame(20)
     expect(group?.querySelector('image')?.getAttribute('href')).toMatch(/f_00(2[5-9]|3[0-3])\.webp/)
     const path=group?.querySelector('path[fill="none"]')?.getAttribute('d')
     expect(path).toBeTruthy()
     icons.add(path)
     expect(apps[app]).toBe(name)
   }
   expect(icons.size).toBe(4)
   lease.id=lease.app='constructor'
   await frame(350)
   expect(await frame(210)).toBeNull()
 }finally{body.dispose();vi.useRealTimers();vi.unstubAllGlobals()}
})

test('双宠原位转向、微调和不绘制的物理子步不打断举手机',async()=>{
 vi.useFakeTimers()
 const {body,layout,set,frame}=await stage('notes')
 try{
   await frame(0)
   expect(await frame(620)).not.toBeNull()
   for(let i=0;i<20;i++){
     body.place(160+i%2,i%2?-1:1,260+i%2)
     body.shift(0,0)
     body.step(.025,false)
     expect(await frame(50)).not.toBeNull()
   }
   expect(layout).toMatchObject({x:161,y:261,facing:-1})
   expect(set.mock.calls).toEqual([[{still:true}]])
 }finally{body.dispose();vi.useRealTimers();vi.unstubAllGlobals()}
})
test('陪看时害羞、小跳后回到同一持机动作，长时续期仍在手里',async()=>{
 vi.useFakeTimers()
 const {body,lease,layout,frame}=await stage('video')
 try{
   await frame(0)
   expect(await frame(620)).not.toBeNull()
   body.do('shy');layout.face='shy'
   expect(await frame(50)).toBeNull()
   expect(await frame(850)).not.toBeNull()
   body.do('hop');layout.mode='air'
   expect(await frame(50)).toBeNull()
   layout.mode='idle';await frame(420)
   expect(await frame(650)).not.toBeNull()
   const frames=new Set()
   for(let i=0;i<100;i++){
     if(i%6===0)lease.until=Date.now()+15000
     const group=await frame(1000)
     const href=group?.querySelector('image')?.getAttribute('href')
     expect(href).toMatch(/f_00(2[5-9]|3[0-3])\.webp/)
     frames.add(href)
   }
   expect(frames.size).toBeGreaterThan(3)
 }finally{body.dispose();vi.useRealTimers();vi.unstubAllGlobals()}
})
test('骨骼持机有抬眼与回落，打字的点按比浏览、陪看更频繁',()=>{
 const sample=(app:string)=>{
   let t=0
   const pose=animatePose(()=>({held:true,phase:'using',app}),()=>t)
   pose()
   const samples=Array.from({length:320},(_,i)=>{t=400+i*50;return pose()})
   expect(samples.some(s=>s.glance>.85)).toBe(true)
   expect(samples.some(s=>s.glance<.1)).toBe(true)
   return samples.filter((s,i)=>s.tap>.5&&samples[i-1]?.tap<=.5).length
 }
 const read=sample('browser')
 expect(sample('qq')).toBeGreaterThan(read)
 expect(read).toBeGreaterThan(sample('video'))
})
test('大步移位和离地立即放手，停稳后同一租约只恢复一次，过期不再掏出',async()=>{
 vi.useFakeTimers()
 const {body,lease,set,frame}=await stage('qq')
 try{
   await frame(0)
   expect(await frame(620)).not.toBeNull()
   body.place(280,-1,260)
   expect(await frame(20)).toBeNull()
   expect(await frame(350)).toBeNull()
   expect(await frame(349)).toBeNull()
   expect(await frame(1)).not.toBeNull()
   expect(await frame(350)).not.toBeNull()
   expect(set.mock.calls).toEqual([[{still:true}],[{still:false}],[{still:true}]])
   body.set({duoAirborne:true})
   expect(await frame(50)).toBeNull()
   expect(await frame(800)).toBeNull()
   body.set({duoAirborne:false})
   await frame(400)
   expect(await frame(620)).not.toBeNull()
   body.place(280,1,110)
   lease.until=Date.now()+100
   expect(await frame(450)).toBeNull()
   expect(await frame(900)).toBeNull()
 }finally{body.dispose();vi.useRealTimers();vi.unstubAllGlobals()}
})
test.each(['戳','拖','放手机'])('主动%s后续期不抢回，新动作仍能掏出',async action=>{
 vi.useFakeTimers()
 const {body,layout,lease,frame}=await stage('notes')
 try{
   await frame(0)
   expect(await frame(620)).not.toBeNull()
   if(action==='戳')body.pointer('down',{})
   if(action==='拖'){layout.pressing=true;layout.mode='drag';await frame(40);layout.pressing=false;layout.mode='idle'}
   if(action==='放手机')body.do('pocketoff')
   lease.until+=6000
   expect(await frame(900)).toBeNull()
   expect(await frame(900)).toBeNull()
   lease.id='two'
   await frame(900)
   expect(await frame(620)).not.toBeNull()
 }finally{body.dispose();vi.useRealTimers();vi.unstubAllGlobals()}
})

test('第三方 API 2 最小只读对象能接入气泡，保留原方法并清理资源',async()=>{
 vi.useFakeTimers()
 const root=document.createElement('div')
 const draw=vi.fn()
 try{
   const factory=()=>Object.freeze({step:draw,do:()=>true,layout:()=>({mode:'idle',x:114,bubble:{x:114,y:55}})})
   const body=await attachBody('custom-one',new URL('https://example.org/'),{host:{root,bounds:()=>({W:300,H:300})},kit:{}},factory,undefined)
   body.set({status:'alarm'});vi.advanceTimersByTime(350)
   expect(root.textContent).toContain('口袋手机 · 闹钟')
   vi.advanceTimersByTime(260);body.step(.02,true)
   expect(draw).toHaveBeenCalledOnce()
   expect(root.textContent).toContain('口袋手机 · 闹钟')
   body.do('pocketoff');expect((root.firstChild as HTMLElement).hidden).toBe(true)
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
