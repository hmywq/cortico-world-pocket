import { expect, test, vi } from 'vitest'
import { createPhone, profileFor } from '../integrations/figure-shared/pocket-prop.js'
test('主人查阅与固定时保持，最后一次操作后空闲 90 秒才收起',()=>{
 vi.useFakeTimers()
 try{
  const p=createPhone(()=>{})
  p.open('home');vi.advanceTimersByTime(65000)
  expect(p.state().phase).toBe('using')
  p.touch();vi.advanceTimersByTime(89000)
  expect(p.state().held).toBe(true)
  p.pin(true);vi.advanceTimersByTime(200000)
  expect(p.state().held).toBe(true)
  p.pin(false);vi.advanceTimersByTime(90300)
  expect(p.state().phase).toBe('rest')
  p.open('video','陪看',true);vi.advanceTimersByTime(180000)
  expect(p.state().phase).toBe('using')
  p.close();vi.advanceTimersByTime(250)
  expect(p.state().phase).toBe('rest')
 }finally{vi.useRealTimers()}
})
test('走动中排队，停稳掏出，连续操作不重播，拖动立即收起，详情保留', () => {
  vi.useFakeTimers()
  try {
    const log: string[] = []
    const p = createPhone((s: {phase:string}) => log.push(s.phase))
    p.pose('walk'); p.open('clock'); vi.advanceTimersByTime(500)
    expect(p.state().phase).toBe('waiting')
    p.pose('idle'); vi.advanceTimersByTime(349)
    expect(p.state().held).toBe(false)
    vi.advanceTimersByTime(261); expect(p.state().phase).toBe('using')
    p.open('notes'); p.pin(true)
    expect(log.filter(v=>v==='drawing')).toHaveLength(1)
    p.pose('drag')
    expect(p.state()).toMatchObject({phase:'rest',held:false,pinned:true})
    expect(vi.getTimerCount()).toBe(0)
    p.pose('idle'); p.open('browser'); vi.advanceTimersByTime(610)
    p.close(); expect(p.state().phase).toBe('putting')
    vi.advanceTimersByTime(200); expect(p.state().phase).toBe('rest')
    expect(vi.getTimerCount()).toBe(0)
    expect(profileFor('xingli').kind).toBe('rig')
    expect(profileFor('my-figure').kind).toBe('bubble')
  } finally { vi.useRealTimers() }
})
