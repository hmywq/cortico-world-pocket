// @vitest-environment jsdom
import {expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {mountPhone} from '../web/phone.js'

const template=readFileSync('sandbox/index.html','utf8')

it('窗口贴边状态显示展开接管，推送展开后恢复放回手机',async()=>{
  document.body.innerHTML=template.split('<body>')[1].split('</body>')[0]
  const root=document.body.appendChild(document.createElement('div')).attachShadow({mode:'open'})
  root.innerHTML=document.body.innerHTML
  let emit:(event:Record<string,unknown>)=>void=()=>{}
  const api=vi.fn(async(method:string,arg:Record<string,unknown>={})=>{
    if(method==='state')return {phone:{phase:'using',held:true},name:'月光',apps:[],desktop:{folded:true}}
    if(method==='layout')return {dock:[],hidden:[],order:[],names:{},icons:{},blur:0,shade:18,opacity:82,glass:54}
    if(method==='theme')return {mode:'light',wall:'mist',style:'xingli'}
    if(method==='music')return {status:'idle',results:[],favorites:[]}
    if(method==='footprint')return {items:[],date:'2026-12-30',offset:0}
    if(method==='companion')return {prefs:{widget:false,bubble:false,share:false}}
    if(method==='window')return true
    if(method==='mood')return null
    throw Error(method)
  })
  const options={lab:true,listen:(handler:typeof emit)=>{emit=handler}}
  await mountPhone(root,api,options)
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
