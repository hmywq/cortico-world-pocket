// @vitest-environment jsdom
import {afterEach,beforeEach,expect,test,vi} from 'vitest'
import {attachBody} from '../integrations/figure-shared/companion.js'

const scenes=[
  ['工作状态-忙碌点按','qq stickers home about store'],
  ['碎碎念-对屏碎碎念','video browser cinema reels'],
  ['下五子棋','arcade game'],['悠闲哼歌','music'],
  ['轻快记录','notes study clock'],['工作状态-清点归档','album memory footprint starpost']
]
const svg='http://www.w3.org/2000/svg'
beforeEach(()=>{vi.useFakeTimers()})
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();document.body.replaceChildren()})

async function stage(names=scenes.map(([name])=>name),live=false){
  const base=new URL('https://example.org/packs/shenshen-maid-single-pocket/')
  const root=document.createElement('div'), g=document.createElementNS(svg,'g')
  document.body.append(root);root.append(g)
  const layout={mode:'idle',pressing:false,bubble:{x:128,y:72},facing:1,face:'neutral'}
  const state={device:{name:'鲸海 Pro',style:'sushifish'},app:'music',held:true,phase:'using',line:'私密 https://example.org/12345'}
  const native=document.createElementNS(svg,'image')
  native.setAttribute('class','shenshen-frame')
  native.setAttribute('x','-175.4');native.setAttribute('y','-56.89')
  native.setAttribute('width','606.8');native.setAttribute('height','341.3')
  const figure={
    extensions:names.map(name=>({clip:'ext/anim/random/'+name,frames:241})),
    draw(parent:Element){
      if(!native.parentNode)parent.append(native)
      native.setAttribute('href','anim/'+layout.mode+'/anim.webp')
      native.setAttribute('transform',layout.facing<0?'':'translate(256 0) scale(-1 1)')
    }
  }
  const kit={createBody:(host:any,o:any)=>({
    step:(_dt:number,draw:boolean)=>{if(draw)o.figure.draw(g,{}, {...layout,t:Date.now()/1000})},
    layout:()=>layout,words:['bubbles'],pointer:(type:string)=>{
      if(type==='move')host.emit('touch',{kind:'pet'})
    },do:()=>true,set:vi.fn()
  })}
  const host={root,emit:vi.fn(),bounds:()=>({W:360,H:320,S:1})}
  const factory=(_base:unknown,o:any)=>o.kit.createBody(host,{figure})
  const lease={id:'one',app:'music',until:Date.now()+30000}
  if(live)vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({...lease})})))
  const body=await attachBody('shenshen-maid-single',base,{kit,host,asset:(p:string)=>new URL(p,base)},factory,live?undefined:()=>state)
  const frame=()=>{
    body.step(.04,true)
    return g.querySelector<SVGImageElement>('image[data-pocket]')
  }
  const badge=()=>root.querySelector<HTMLElement>('[role="status"]')
  return {state,body,layout,frame,native,badge,root,lease,host}
}

test('六类场景逐个切换，使用原图坐标和单文件，不重播、不带出正文',async()=>{
  const {state,body,layout,frame,native,badge,root}=await stage()
  for(const [name,apps] of scenes){
    for(const app of apps.split(' ')){
      state.app=app
      const picture=frame()
      expect(decodeURI(picture?.getAttribute('href')??'')).toContain('/ext/anim/random/'+name+'/anim.webp')
      picture!.dispatchEvent(new Event('load'))
      expect(frame()).toBe(picture)
      for(const key of ['x','y','width','height'])expect(picture!.getAttribute(key)).toBe(native.getAttribute(key))
      expect(native.style.visibility).toBe('hidden')
      expect(badge()?.textContent).toContain('鲸海 Pro · ')
      expect(badge()?.querySelector('svg')).toBeTruthy()
      expect(root.innerHTML).not.toMatch(/私密|12345/)
    }
  }
  layout.facing=-1
  state.phase='putting'
  expect(frame()).toBeNull()
  expect(native.style.visibility).toBe('')
  expect(native.getAttribute('transform')).toBe('')
  expect(badge()?.hidden).toBe(true)
  body.dispose()
  expect(badge()).toBeNull()
})

test('缺少扩展、仅部分可用或清单中有损坏资源时，原动作一直可见，异步回调不串场',async()=>{
  const empty=await stage([])
  expect(empty.frame()).toBeNull()
  expect(empty.badge()?.textContent).toContain('鲸海 Pro · 听歌')
  expect(empty.native.style.visibility).toBe('')
  empty.body.dispose()
  const {state,body,frame,native}=await stage(['工作状态-忙碌点按','下五子棋'])
  const first=frame()!
  expect(decodeURI(first.getAttribute('href')!)).toContain('忙碌点按')
  state.app='game'
  const second=frame()!
  first.dispatchEvent(new Event('load'))
  expect(native.style.visibility).toBe('')
  second.dispatchEvent(new Event('error'))
  const backup=frame()!
  expect(decodeURI(backup.getAttribute('href')!)).toContain('忙碌点按')
  backup.dispatchEvent(new Event('error'))
  expect(frame()).toBeNull()
  expect(native.style.visibility).toBe('')
  body.dispose()
})

test('抚摸不需要按下鼠标，原生触摸事件优先，反应结束后恢复持机',async()=>{
  const {body,frame,badge,host}=await stage()
  frame()!.dispatchEvent(new Event('load'))
  body.pointer('move',{})
  expect(host.emit).toHaveBeenCalledWith('touch',{kind:'pet'})
  expect(!!frame()).toBe(false)
  expect(badge()?.hidden).toBe(true)
  vi.advanceTimersByTime(1000)
  expect(frame()).not.toBeNull()
  body.dispose()
})

test('走跑、拎起与戳摸立即让位，停稳后同一有效租约恢复，主动放下或过期不重开',async()=>{
  const {body,layout,frame,badge,native,lease}=await stage(undefined,true)
  const tick=async(ms:number)=>{
    await vi.advanceTimersByTimeAsync(ms)
    frame()
    await vi.advanceTimersByTimeAsync(0)
    return frame()
  }
  expect(body.words).toEqual(['bubbles','pocket','pocketoff'])
  await tick(0)
  expect(await tick(350)).not.toBeNull()
  for(const mode of ['walk','run','drag','poke']){
    if(mode==='poke'){layout.pressing=true;body.pointer('down',{})}
    else layout.mode=mode
    expect(!!(await tick(25)),mode).toBe(false)
    expect(badge()?.hidden).toBe(true)
    expect(native.style.visibility).toBe('')
    await tick(900)
    layout.mode='idle';layout.pressing=false
    await tick(20)
    await tick(900)
    expect(await tick(350),mode).not.toBeNull()
  }
  body.do('pocketoff')
  expect(!!frame(),'主动收起').toBe(false)
  expect(!!(await tick(1100)),'旧信号').toBe(false)
  lease.id='two';lease.app='reels';lease.until=Date.now()+1500
  await tick(900)
  expect(decodeURI((await tick(370))?.getAttribute('href')??'')).toContain('对屏碎碎念')
  expect(!!(await tick(230)),'到期').toBe(false)
  body.dispose()
  expect(vi.getTimerCount()).toBe(0)
})
