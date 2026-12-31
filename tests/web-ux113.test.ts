// @vitest-environment jsdom
import {expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {mountPhone} from '../web/phone.js'

const template=readFileSync('sandbox/index.html','utf8')

async function mount(lab:boolean){
  document.body.innerHTML=template.split('<body>')[1].split('</body>')[0]
  const root=document.body.appendChild(document.createElement('div')).attachShadow({mode:'open'})
  root.innerHTML=document.body.innerHTML
  let emit:(event:Record<string,unknown>)=>void=()=>{}
  const api=vi.fn(async(method:string,arg:Record<string,unknown>={}):Promise<unknown>=>{
    if(method==='state')return {phone:{phase:'using',held:true},name:'月光',apps:lab?[]:[{id:'clock',name:'闹钟',icon:'alarm-clock'}],desktop:{folded:true}}
    if(method==='layout')return {dock:[],hidden:[],order:[],names:{},icons:{},blur:0,shade:18,opacity:82,glass:54}
    if(method==='theme')return {mode:'light',wall:'mist',style:'xingli'}
    if(method==='music')return {status:'idle',results:[],favorites:[]}
    if(method==='footprint')return {items:[],date:'2026-12-30',offset:0}
    if(method==='companion')return {prefs:{widget:false,bubble:false,share:false}}
    if(method==='window')return true
    if(method==='mood')return null
    throw Error(method)
  })
  const options={lab,listen:(handler:typeof emit)=>{emit=handler}}
  const phone=await mountPhone(root,api,options)
  return {root,api,emit,phone,get:(selector:string)=>root.querySelector<HTMLElement>(selector)}
}

it('闹钟读失败可重试，区分未核实、已保存和原生空列表',async()=>{
  const {get,phone,api,emit}=await mount(false)
  api.mockRejectedValueOnce(Error('操作未完成，请检查内容与状态'))
  await phone.openTab('clock',false)
  expect(get('#view')!.textContent).toContain('暂时读不到原生闹钟')
  expect(get('#view')!.textContent).not.toContain('还没有闹钟')
  const row={id:'a1',note:'出门',at:Date.now()+600000,verified:true}
  api.mockResolvedValueOnce({items:[row]})
  get('#retryAlarms')!.click()
  await vi.waitFor(()=>expect(get('#view')!.textContent).toContain('已核对落盘'))
  expect(get('#alarmForm')).toBeNull()
  emit({type:'alarms',nativeUnavailable:true,items:[{...row,cinema:true,note:'约片'}]})
  expect(get('#view')!.textContent).toContain('暂时读不到原生闹钟')
  expect(get('#view')!.textContent).toContain('约片 · 本机')
  expect(get('#view')!.textContent).not.toContain('出门')
  emit({type:'alarms',items:[]})
  expect(get('#view')!.textContent).toContain('还没有闹钟')
  expect(get('#retryAlarms')).toBeNull()
})

it('窗口贴边状态显示展开接管，推送展开后恢复放回手机',async()=>{
  const {root,api,emit}=await mount(true)
  const take=root.querySelector<HTMLButtonElement>('#take')!
  expect(take.textContent).toContain('展开接管')
  take.click()
  expect(api).toHaveBeenCalledWith('window',{command:'unfold'})
  expect(take.textContent).toContain('展开接管')
  emit({type:'window-state',folded:false})
  expect(take.textContent).toContain('放回手机')
  emit({type:'window-state',folded:true})
  expect(take.textContent).toContain('展开接管')
})

it('其他应用摘要只更新灵动岛，不切页、不抢焦点，过期还原新机名',async()=>{
  const {get,api,emit,root}=await mount(false)
  const device=get('#device')!,view=get('#view')!
  const grid=view.querySelector('.appgrid')!
  expect(grid).toBeTruthy()
  device.focus()
  api.mockClear()
  emit({type:'activity',label:'星邮 · 狼人杀 · 投票'})
  emit({type:'name',name:'海风'})
  expect(device.textContent).toBe('星邮 · 狼人杀 · 投票')
  expect(get('#liveBubble')!.textContent).toBe(device.textContent)
  expect(root.activeElement).toBe(device)
  expect(api).not.toHaveBeenCalled()
  emit({type:'activity',label:''})
  expect(device.textContent).toBe('海风')
  expect(get('#liveBubble')!.hidden).toBe(true)
  expect(view.querySelector('.appgrid')).toBe(grid)
  expect(view.querySelector('[data-name]')!.textContent).toBe('海风')
})
