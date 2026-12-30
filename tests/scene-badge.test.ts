// @vitest-environment jsdom
import {it,vi,expect,afterEach} from 'vitest'
import {attachBody} from '../integrations/figure-shared/companion.js'

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();document.body.replaceChildren()})
const models=['coo','kitten','whale','gemini-pet','shenshen-actions','shenshen-maid-single','xingli','unknown-body']
it.each(models)('%s 共用唯一头顶标，机名、主题跟随，轻触让位，收起清理',async id=>{
  vi.useFakeTimers()
  const root=document.body.appendChild(document.createElement('div'))
  const layout={mode:'idle',x:140,bubble:{x:147,y:85},box:{x:58,y:76,w:164,h:180}}
  const host={root,bounds:()=>({W:360,H:290,S:1}),emit:vi.fn()}
  const native={step:vi.fn(),layout:()=>layout,do:()=>true,set:vi.fn(),toStage:()=>({x:125,y:195})}
  const kit={createBody:(h:typeof host)=>({...native,pointer:()=>h.emit('touch',{kind:'poke'})})}
  const state={app:'music',phase:'using',held:true,line:'不能展示的内容',device:{name:'星海小米 15',style:'xingli',mode:'light'}}
  const body=await attachBody(id,new URL('https://example.org/'),{host,kit},
    (_base:unknown,o:any)=>id==='xingli'?{draw:vi.fn()}:o.kit.createBody(o.host,{figure:{draw:vi.fn()}}),()=>state)
  try{
    body.step(.016,true)
    const badges=root.querySelectorAll<HTMLElement>('[role=status]')
    expect(badges).toHaveLength(1)
    const badge=badges[0]
    expect(badge.textContent).toBe('星海小米 15 · 听歌')
    expect(parseFloat(badge.style.top)).toBeLessThanOrEqual(layout.box.y)
    expect(badge.querySelector('svg')).toBeTruthy()
    expect(badge.hidden).toBe(false)
    state.app='arcade'
    state.device={name:'鲸海 Pro',style:'sushifish',mode:'dark'}
    body.step(.016,true)
    expect(badge.textContent).toBe('鲸海 Pro · 下棋')
    expect(badge.dataset.style).toBe('sushifish')
    expect(badge.dataset.mode).toBe('dark')
    expect(root.innerHTML).not.toContain(state.line)
    body.pointer('move',{})
    expect(badge.hidden).toBe(true)
    vi.advanceTimersByTime(1000);body.step(.016,true)
    expect(badge.hidden).toBe(false)
    state.phase='putting';body.step(.016,true)
    expect(badge.hidden).toBe(true)
    state.phase='rest';state.held=false
    body.step(.016,true)
    expect(badge.hidden).toBe(true)
  }finally{body.dispose()}
  expect(root.querySelector('[role=status]')).toBeNull()
})

it('手机信号原地换机名不会重播举手机，过期和恶意文本安全处理',async()=>{
  vi.useFakeTimers()
  const root=document.body.appendChild(document.createElement('div'))
  const lease={id:'a',app:'album',until:Date.now()+4000,device:{name:'鲸海 Pro',style:'sushifish',mode:'light'}}
  vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>structuredClone(lease)})))
  const set=vi.fn()
  const body=await attachBody('coo',new URL('https://example.org/coo-pocket/'),
    {host:{root,bounds:()=>({W:300,H:290})},kit:{},asset:(f:string)=>f},()=>({
     step:vi.fn(),set,layout:()=>({x:120,mode:'idle',bubble:{x:120,y:68}})
    }),undefined)
  const tick=async(n:number)=>{await vi.advanceTimersByTimeAsync(n);body.step(.02,true);await vi.advanceTimersByTimeAsync(0)}
  try{
    await tick(0);await tick(660)
    const badge=root.querySelector<HTMLElement>('[role=status]')!
    expect(badge.textContent).toBe('鲸海 Pro · 相册')
    lease.device.name='<img src=x>小米'
    await tick(850);await tick(20)
    expect(badge.querySelector('img')).toBeNull()
    expect(badge.textContent).toContain('小米')
    expect(set.mock.calls.filter(([a])=>a.still)).toHaveLength(1)
    await tick(3300);await tick(250)
    expect(badge.hidden).toBe(true)
  }finally{body.dispose()}
})
