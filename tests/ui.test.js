// @vitest-environment jsdom
import {it,expect,vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {mountPhone} from '../web/phone.js'
import {PhoneApps} from '../src/apps.ts'
import {memoryInfo} from '../src/native.ts'

const template=readFileSync('sandbox/index.html','utf8')
const apps=new PhoneApps(()=>{})
apps.register({id:'album',name:'相册',icon:'image',actions:[],render:()=>({title:'星空',text:'<img src=x>'}),run(){}})
const path='handoffs/手记.md'
it.each([['comments','bili'],['subtitles','bili'],['page','page'],['visual','visual'],['search','search'],['info','info']])('浏览器恢复 %s 时来源有效',async(kind,expected)=>{
 const {emit,get}=await mount(true)
 emit({type:'display',app:'browser',sequence:2,action:'loading',params:{kind,bvid:kind==='subtitles'?'BV1234567890':undefined}})
 await vi.waitFor(()=>expect(get('#lookup select')?.value).toBe(expected))
})
it('状态栏独立跨分钟，便签在窄屏使用短提示',async()=>{
 vi.useFakeTimers()
 try{
   vi.setSystemTime(new Date(2026,11,27,4,39,59,900))
   const {phone,get}=await mount(true)
   await phone.openTab('notes')
   expect(get('#time').textContent).toBe('04:39')
   await vi.advanceTimersByTimeAsync(200)
   expect(get('#time').textContent).toBe('04:40')
   expect(get('#find input').placeholder).toBe('搜索便签…')
 }finally{vi.useRealTimers()}
})
async function mount(shadow){
 document.body.innerHTML=template.split('<body>')[1].split('</body>')[0]
 const root=shadow?document.body.appendChild(document.createElement('div')).attachShadow({mode:'open'}):document
 if(shadow)root.innerHTML=document.body.innerHTML
 let emit
 const api=vi.fn(async(method,arg={})=>{
   switch(method){
     case 'state':return {phone:{phase:'using',held:true},display:{app:'home',action:'open',sequence:1},name:'月光',apps:apps.list()}
     case 'notes':return {items:[],rev:0}
     case 'stickers':return {rev:'v1',items:['开心','未知','未知'].map((emotion,i)=>({emotion,label:['草莓','西瓜','月饼'][i],file:'f'+i,tag:'水果'}))}
     case 'sticker-picture':return 'data:image/png;base64,AA=='
     case 'sticker-edit':return {changed:arg.files.length}
     case 'sticker-prepare':return {count:arg.files.length,token:'once'}
     case 'sticker-cancel':case 'qq-dismiss':return true
     case 'memory':return arg.path?{path,revision:'a'.repeat(64),content:'原稿'}:{rows:[memoryInfo(path)]}
     case 'memory-excerpts':return [{path,summary:'原稿'}]
     case 'memory-prepare':return {...memoryInfo(path),token:'nonce',reason:'预览'}
     case 'memory-confirm':return {ok:true,committed:true,revision:'b'.repeat(64)}
     case 'app-page':return apps.page(arg.app,new AbortController().signal)
     case 'preview-app':case 'memory-cancel':return true
     default:throw Error(method)
   }
 })
 const phone=await mountPhone(root,api,{lab:!shadow,listen:fn=>{emit=fn}})
 return {api,phone,emit,get:selector=>root.querySelector(selector)}
}
it('面板可筛选、选择多张、取消删除和批改别名，操作时不被 QQ 打断',async()=>{
 const {get,phone,api,emit}=await mount(true)
 await phone.openTab('stickers')
 get('[data-mood="未知"]').click()
 expect(get('.stickerGrid').children).toHaveLength(2)
 get('#multi').click()
 get('#selectAll').click()
 get('#removeStickers').click()
 await vi.waitFor(()=>expect(get('#confirmDelete')).toBeTruthy())
 expect(get('.risk').textContent).toContain('2 张')
 get('#cancelSheet').click()
 expect(api.mock.calls.some(([m])=>m==='sticker-delete')).toBe(false)
 get('#editStickers').click()
 emit({type:'qq',show:{kind:'戳一戳',until:Date.now()+5000}})
 expect(get('#qqStage')).toBeNull()
 get('#alias').value='圆圆'
 get('[data-choice="可爱"]').click()
 get('#saveStickers').click()
 await vi.waitFor(()=>expect(api).toHaveBeenCalledWith('sticker-edit',{files:['f1','f2'],rev:'v1',patch:{label:'圆圆',emotion:'可爱'}}))
})
it('QQ 气泡为临时纯文本，收起后回到原页面',async()=>{
 const {get,emit}=await mount(true)
 emit({type:'qq',show:{target:'群聊',text:'<img src=x>',kind:'发送消息',at:Date.now(),until:Date.now()+12000}})
 expect(get('#qqStage')).toBeTruthy()
 expect(get('#qqStage img')).toBeNull()
 emit({type:'qq',show:null})
 expect(get('#qqStage')).toBeNull()
 expect(get('.sky')).toBeTruthy()
})
it.each([true,false])('已有开机事件时首屏可点，扩展文本安全展示，状态栏可改名 · shadow %s',async shadow=>{
 const {get,phone}=await mount(shadow)
 expect(get('.sky')?.textContent).toContain('月光')
 get('#device').click()
 expect(get('#rename input').value).toBe('月光')
 await phone.openTab('album')
 expect(get('#view').textContent).toContain('<img src=x>')
 expect(get('#view img')).toBeNull()
})
it('侧滑详情，编辑中不被演出切走，取消不写，明确确认才提交',async()=>{
 const {get,api,phone,emit}=await mount(false)
 await phone.openTab('memory')
 await get('.journal').onclick()
 expect(get('#memoryList')).toBeNull()
 get('#editMemory').click()
 const draft=get('#memoryDraft')
 draft.value='新稿';draft.dispatchEvent(new Event('input'))
 emit({type:'display',sequence:2,app:'browser',action:'open'})
 expect(get('#memoryDraft').value).toBe('新稿')
 const count=()=>api.mock.calls.filter(([method])=>method==='memory-confirm').length
 get('#saveMemory').click()
 await vi.waitFor(()=>expect(get('#riskText').textContent).toContain('衔接'))
 get('#dismissRisk').click()
 expect(count()).toBe(0)
 get('#saveMemory').click()
 await vi.waitFor(()=>expect(get('#confirmRisk')).toBeTruthy())
 get('#confirmRisk').click()
 await vi.waitFor(()=>expect(get('#docBody').textContent).toBe('新稿'))
 expect(count()).toBe(1)
 expect(get('#toast').textContent).toContain('版本历史')
})
