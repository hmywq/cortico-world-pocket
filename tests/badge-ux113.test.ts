// @vitest-environment jsdom
import {afterEach,beforeEach,expect,test,vi} from 'vitest'
import {attachBody} from '../integrations/figure-shared/companion.js'
import {geminiKit} from '../integrations/figure-shared/gemini.js'
import {createPhone,mountProp} from '../integrations/figure-shared/pocket-prop.js'

// jsdom supplies the DOM. Drive the browser animation boundary with a deterministic clock.
function animationClock(){
  const effects=new Map<Element,{opacity:()=>number}>()
  const animate=vi.fn(function(this:Element,frames:Keyframe[],options:KeyframeAnimationOptions){
    const from=Number(frames[0].opacity),to=Number(frames[1].opacity)
    const start=Date.now(),duration=Number(options.duration)
    const animation={onfinish:null as (()=>void)|null,cancel(){
      clearTimeout(timer)
      effects.delete(thisElement)
    }}
    const thisElement=this
    const timer=setTimeout(()=>animation.onfinish?.(),duration)
    effects.set(this,{opacity:()=>from+(to-from)*Math.min(1,(Date.now()-start)/duration)})
    return animation
  })
  Object.defineProperty(Element.prototype,'animate',{configurable:true,value:animate})
  const computed=window.getComputedStyle.bind(window)
  vi.spyOn(window,'getComputedStyle').mockImplementation(el=>{
    const style=computed(el),effect=effects.get(el)
    if(effect)Object.defineProperty(style,'opacity',{value:String(effect.opacity())})
    return style
  })
  return {animate,opacity:(el:Element)=>Number(getComputedStyle(el).opacity||'1')}
}

beforeEach(()=>vi.useFakeTimers())
afterEach(()=>{
  Reflect.deleteProperty(Element.prototype,'animate')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.body.replaceChildren()
})

function rootElement(){
  return document.body.appendChild(document.createElement('div'))
}

function motionPreference(initial=false){
  const media=Object.assign(new EventTarget(),{matches:initial})
  vi.stubGlobal('matchMedia',()=>media)
  return (matches:boolean)=>{
    media.matches=matches
    media.dispatchEvent(Object.assign(new Event('change'),{matches}))
  }
}

test('通用状态标切最新文案，收起途中重开时从当前透明度反转',()=>{
  const {opacity}=animationClock()
  const root=rootElement(),prop=mountProp(root,{kind:'bubble'})
  const phone=createPhone((s:ReturnType<ReturnType<typeof createPhone>['state']>)=>prop.update(s,140,80))
  const badge=root.querySelector<HTMLElement>('[role=status]')!
  phone.open('clock','私密内容',true)
  vi.advanceTimersByTime(350)
  expect(badge.textContent).toBe('口袋手机 · 闹钟')
  expect(badge.hidden).toBe(false)
  expect(opacity(badge)).toBe(0)
  vi.advanceTimersByTime(80)
  expect(opacity(badge)).toBeGreaterThan(0)
  expect(opacity(badge)).toBeLessThan(1)
  vi.advanceTimersByTime(180)
  expect(badge.textContent).toBe('口袋手机 · 闹钟')
  phone.open('notes','私密内容',true)
  expect(badge.textContent).toBe('口袋手机 · 便签')
  phone.close()
  expect(badge.textContent).toBe('口袋手机 · 便签')
  vi.advanceTimersByTime(50)
  const fading=opacity(badge)
  expect(fading).toBeGreaterThan(0)
  expect(fading).toBeLessThan(1)
  phone.open('qq','私密内容',true)
  expect(badge.textContent).toBe('口袋手机 · 聊天')
  expect(opacity(badge)).toBeCloseTo(fading)
  vi.advanceTimersByTime(230)
  expect(badge.hidden).toBe(false)
  expect(opacity(badge)).toBe(1)
  phone.close()
  vi.advanceTimersByTime(200)
  expect(badge.hidden).toBe(true)
  prop.dispose();phone.dispose()
  expect(vi.getTimerCount()).toBe(0)
})

const svg='http://www.w3.org/2000/svg'
const base=new URL('https://example.test/figure/')

test('深深常规收起时原生帧立即恢复，状态标保留锚点淡出，重开后戳摸立即隐藏',async()=>{
  const {opacity,animate}=animationClock()
  const root=rootElement(),stage=root.appendChild(document.createElementNS(svg,'svg'))
  root.style.opacity='.38'
  const native=stage.appendChild(document.createElementNS(svg,'image'))
  native.setAttribute('class','shenshen-frame')
  const phone={held:true,phase:'using',app:'qq',device:{name:'鲸海 Pro',style:'sushifish'}}
  const figure={extensions:[{clip:'ext/anim/random/工作状态-忙碌点按'}]}
  const host={root,bounds:()=>({W:320,H:300})}
  const kit={createBody:(renderer:typeof host&{emit?:(kind:string,detail:unknown)=>void},_options:{figure:typeof figure})=>({
    step:()=>{},layout:()=>({mode:'idle',bubble:{x:140,y:76}}),
    pointer:()=>renderer.emit?.('touch',{kind:'pet'})
  })}
  const body=await attachBody('shenshen',base,{host,kit},
    (_base:unknown,opts:{kit:typeof kit})=>opts.kit.createBody(host,{figure}),()=>phone)
  body.step(.04,true)
  stage.querySelector('[data-pocket]')!.dispatchEvent(new Event('load'))
  expect(native.style.visibility).toBe('hidden')
  const badge=root.querySelector<HTMLElement>('[role=status]')!
  expect(badge.textContent).toBe('鲸海 Pro · 聊天')
  vi.advanceTimersByTime(180)
  phone.app='stickers'
  body.step(.04,true)
  expect(badge.textContent).toBe('鲸海 Pro · 表情')
  const following=animate.mock.calls.length
  body.step(.04,true)
  expect(animate).toHaveBeenCalledTimes(following)
  phone.phase='putting'
  body.step(.04,true)
  expect(stage.querySelector('[data-pocket]')).toBeNull()
  expect(native.style.visibility).toBe('')
  expect(badge.hidden).toBe(false)
  expect([badge.style.left,badge.style.top]).toEqual(['140px','70px'])
  vi.advanceTimersByTime(50)
  const fading=opacity(badge)
  expect(fading).toBeGreaterThan(0)
  expect(fading).toBeLessThan(1)
  phone.phase='using';phone.app='qq'
  body.step(.04,true)
  expect(opacity(badge)).toBeCloseTo(fading)
  expect(badge.textContent).toBe('鲸海 Pro · 聊天')
  vi.advanceTimersByTime(200)
  expect(badge.hidden).toBe(false)
  expect(root.style.opacity).toBe('0.38')
  body.pointer('move',{})
  expect(badge.hidden).toBe(true)
  body.dispose()
  expect(vi.getTimerCount()).toBe(0)
})

function geminiStage(){
  const stage=rootElement().appendChild(document.createElementNS(svg,'svg'))
  const phone={held:true,phase:'using',app:'qq',device:{name:'鲸海 Pro',style:'sushifish'}}
  const original=vi.fn()
  const figure={draw:original}
  geminiKit({createBody:()=>{}},base,()=>phone).createBody({}, {figure})
  const draw=(t:number)=>figure.draw(stage,{}, {t,mode:'idle',face:'neutral'})
  return {stage,phone,draw,original}
}

test('Gemini 横握帧继续播放，屏幕标记切图标、收起淡出并能快速反转',()=>{
  const {opacity,animate}=animationClock()
  const {stage,phone,draw,original}=geminiStage()
  draw(0)
  const group=stage.querySelector('[data-pocket]')!
  const screen=group.querySelector('g')!
  const frame=group.querySelector('image')!
  const icon=screen.querySelector('path[fill="none"]')!
  const firstIcon=icon.getAttribute('d')
  expect(frame.getAttribute('href')).toContain('action-058/f_0025.webp')
  expect(opacity(screen)).toBe(0)
  vi.advanceTimersByTime(60)
  expect(opacity(screen)).toBeGreaterThan(0)
  expect(opacity(screen)).toBeLessThan(1)
  vi.advanceTimersByTime(120)
  draw(.5)
  expect(opacity(screen)).toBe(1)
  phone.app='notes';draw(.6)
  expect(icon.getAttribute('d')).not.toBe(firstIcon)
  expect(opacity(icon)).toBeLessThan(1)
  const following=animate.mock.calls.length
  draw(.61)
  expect(animate).toHaveBeenCalledTimes(following)
  phone.phase='putting';draw(.62)
  vi.advanceTimersByTime(40);draw(.66)
  const fading=opacity(screen)
  expect(fading).toBeGreaterThan(0)
  expect(fading).toBeLessThan(1)
  expect(frame.getAttribute('href')).toContain('action-058/f_0024.webp')
  phone.phase='using';draw(.67)
  expect(opacity(screen)).toBeCloseTo(fading)
  vi.advanceTimersByTime(180)
  expect(opacity(screen)).toBe(1)
  phone.phase='putting';draw(.86)
  vi.advanceTimersByTime(110);draw(.97)
  expect(screen.getAttribute('display')).toBe('none')
  expect(frame.getAttribute('href')).toContain('action-058/f_0020.webp')
  phone.phase='rest';phone.held=false;draw(1.07)
  expect(group.getAttribute('display')).toBe('none')
  expect(original).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

test('播放中打开减少动态效果会即刻收完，之后只更新通用状态标文案和显隐',()=>{
  const setReduced=motionPreference()
  const {animate,opacity}=animationClock()
  const root=rootElement(), prop=mountProp(root,{kind:'bubble'})
  const badge=root.querySelector<HTMLElement>('[role=status]')!
  const s={held:true,phase:'using',app:'video'}
  prop.update(s,140,80)
  vi.advanceTimersByTime(80)
  prop.update({...s,phase:'putting'},140,80)
  expect(badge.hidden).toBe(false)
  expect(opacity(badge)).toBeGreaterThan(0)
  setReduced(true)
  expect(badge.hidden).toBe(true)
  const prior=animate.mock.calls.length
  prop.update(s,140,80)
  prop.update({...s,app:'music'},140,80)
  expect(badge.textContent).toBe('口袋手机 · 听歌')
  expect(opacity(badge)).toBe(1)
  prop.update({...s,phase:'putting'},140,80)
  expect(badge.hidden).toBe(true)
  expect(animate).toHaveBeenCalledTimes(prior)
  prop.dispose()
  expect(vi.getTimerCount()).toBe(0)
})

test('减少动态效果时 Gemini 标记不闪动，切换图标和原生帧仍正常',()=>{
  motionPreference(true)
  const {opacity,animate}=animationClock()
  const {stage,phone,draw}=geminiStage()
  draw(0)
  const group=stage.querySelector('[data-pocket]')!
  const screen=group.querySelector('g')!
  const frame=group.querySelector('image')!
  const icon=screen.querySelector('path[fill="none"]')!
  const dot=screen.querySelector('circle')!
  const firstIcon=icon.getAttribute('d'), firstFrame=frame.getAttribute('href')
  expect(opacity(screen)).toBe(1)
  draw(2)
  expect(frame.getAttribute('href')).not.toBe(firstFrame)
  expect([dot.getAttribute('cx'),dot.getAttribute('r')]).toEqual(['-12','1'])
  phone.app='browser';draw(2.1)
  expect(icon.getAttribute('d')).not.toBe(firstIcon)
  expect(dot.getAttribute('cy')).toBe('4')
  phone.phase='putting';draw(2.2)
  expect(opacity(screen)).toBe(0)
  expect(animate).not.toHaveBeenCalled()
})
