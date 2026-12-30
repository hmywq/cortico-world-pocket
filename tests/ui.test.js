// @vitest-environment jsdom
import {it,expect,vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {mountPhone} from '../web/phone.js'
import {PhoneApps} from '../src/apps.ts'
import {memoryInfo} from '../src/native.ts'
import {Notes} from '../src/notes.ts'
import pkg from '../package.json'

const template=readFileSync('sandbox/index.html','utf8')
const apps=new PhoneApps(()=>{})
apps.register({id:'gallery',name:'图集',icon:'image',actions:[],render:()=>({title:'星空',text:'<img src=x>'}),run(){}})
const path='handoffs/手记.md'
it.each([['comments','bili'],['subtitles','bili'],['page','page'],['visual','visual'],['search','search'],['info','info']])('浏览器恢复 %s 时来源有效',async(kind,expected)=>{
 const {emit,get}=await mount(true)
 emit({type:'display',app:'browser',sequence:2,action:'loading',params:kind==='visual'?{kind:'page',mode:'visual'}:{kind,bvid:kind==='subtitles'?'BV1234567890':undefined}})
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
it('播放与陪看事件同步到浏览器和手机主按钮，切页后保留状态',async()=>{
 const {emit,get,phone}=await mount(true)
 await phone.openTab('browser')
 emit({type:'video',open:true})
 expect(get('#take span').textContent).toBe('关闭播放')
 expect(get('#autoWatch').getAttribute('aria-pressed')).toBe('false')
 await phone.openTab('home')
 emit({type:'cowatch',enabled:true})
 await phone.openTab('browser')
 expect(get('#autoWatch').getAttribute('aria-pressed')).toBe('true')
 emit({type:'video',open:false})
 expect(get('#playing').hidden).toBe(true)
 expect(get('#take span').textContent).toBe('放回手机')
})
it('网页画面提交后切回浏览器，保留视觉模式和原网址',async()=>{
 const {phone,get,api}=await mount(true)
 await phone.openTab('browser')
 const form=get('#lookup'),url='https://example.org/'
 form.elements.kind.value='visual';form.elements.value.value=url;form.requestSubmit()
 expect(api).toHaveBeenCalledWith('read',{kind:'page',mode:'visual',url})
 await phone.openTab('home');await phone.openTab('browser')
 expect(get('#lookup select').value).toBe('visual')
 expect(get('#lookup input').value).toBe(url)
})
it('再次进入手机网页会清除上次的访问错误',async()=>{
 const {emit,get,phone}=await mount(true)
 await phone.openTab('browser')
 emit({type:'display',app:'browser',sequence:2,action:'error',label:'访问受限'})
 expect(get('#results').textContent).toContain('访问受限')
 emit({type:'display',app:'browser',sequence:3,action:'web'})
 expect(get('#results').textContent).toBe('')
})
it('收藏栏提供 B 站，直达文章后可收藏、取消，标题纯文本',async()=>{
 const {get,phone,api}=await mount(true)
 await phone.openTab('browser')
 await vi.waitFor(()=>expect(get('#openBili')?.textContent).toContain('B 站'))
 expect(get('.bookStrip img')).toBeNull()
 await get('[data-book="1"]').onclick({preventDefault(){}})
 expect(api).toHaveBeenCalledWith('read',{kind:'page',url:'https://example.org/'})
 await vi.waitFor(()=>expect(get('#saveBook')?.textContent).toContain('收藏此页'))
 await get('#saveBook').onclick({preventDefault(){}})
 expect(api).toHaveBeenCalledWith('read',{kind:'bookmark',do:'save'})
 expect(get('#saveBook').textContent).toContain('取消收藏')
 await get('#saveBook').onclick({preventDefault(){}})
 expect(api).toHaveBeenCalledWith('read',{kind:'bookmark',do:'remove',id:2})
})
it('首页四列、悬浮 Dock、最近便签和小组件分屏',async()=>{
 const {get}=await mount(false)
 const grid=get('.appgrid')
 expect([...grid.children].slice(0,5).map(b=>b.textContent)).toEqual(['闹钟','便签','记忆','表情','相册'])
 expect(get('#view .entry').textContent).toContain('星光')
 expect(template).toMatch(/href="\/phone\.css".*href="\/life\.css"/s)
 const css=readFileSync('web/phone.css','utf8')+readFileSync('web/life.css','utf8')
 expect(css).toMatch(/\.appgrid\{[^}]*grid-template-columns:repeat\(4,/)
 expect([...grid.children].map(b=>b.textContent)).toContain('壁纸')
 expect([...get('.dock').children].map(b=>b.textContent)).toEqual(['QQ','小电视','浏览器','设置'])
 expect(get('.widgetsPage').hidden).toBe(true)
 get('[data-page="1"]').click()
 expect(grid.hidden).toBe(true)
 expect(get('#mini').textContent).toContain('听歌')
 expect(get('#trail').textContent).toContain('今日足迹')
 expect(get('.widgetsPage').hidden).toBe(false)
})
it('另一端改名时同步闲置输入框并恢复演出，保留未提交的型号草稿',async()=>{
 const {get,emit,phone}=await mount(true)
 await phone.openTab('about')
 emit({type:'name',name:'小米 15 Ultra'})
 expect(get('#rename input').value).toBe('小米 15 Ultra')
 expect(get('[data-model="小米 15 Ultra"]').getAttribute('aria-pressed')).toBe('true')
 emit({type:'display',sequence:3,app:'home',action:'open'})
 await vi.waitFor(()=>expect(get('.sky strong')?.textContent).toBe('小米 15 Ultra'))
 await phone.openTab('about')
 get('[data-model="星海 Pro"]').click()
 emit({type:'name',name:'红米 K90'})
 expect(get('#rename input').value).toBe('星海 Pro')
})
it('型号胶囊仅填入，保存后状态栏和欢迎卡联动',async()=>{
 const {get,api,phone}=await mount(true)
 await phone.openTab('about')
 const preset=get('[data-model="星海 Pro"]')
 preset.click()
 expect(get('#rename input').value).toBe('星海 Pro')
 expect(get('#device').textContent).toBe('月光')
 await get('#rename').onsubmit({preventDefault(){}})
 expect(api).toHaveBeenCalledWith('act',{op:'rename',name:'星海 Pro'})
 await phone.openTab('home')
 expect(get('#device').textContent).toBe('星海 Pro')
 expect(get('.sky strong').textContent).toBe('星海 Pro')
})
it('深海预设下六格壁纸、图标、快捷型号与重置相互独立',async()=>{
 const db=new Notes(':memory:','sushifish')
 try{
   const {get,phone,emit}=await mount(true,db)
   await phone.openTab('about')
   const screen=get('.screen')
   expect(screen.dataset.style).toBe('sushifish')
   expect(get('.deviceCard small').textContent).toContain('v'+pkg.version)
   expect([...screen.querySelectorAll('[data-model]')].map(b=>b.dataset.model)).toEqual(['鲸海 Pro','深海 Ultra','iPhone 17 Pro','小米 15 Ultra','红米 K90'])
   expect(get('[data-wall="sushifish"][title]').textContent).toBe('苏轼鱼')
   await get('button[data-style="xingli"]').onclick({preventDefault(){}})
   expect(get('.deviceCard [data-lucide="orbit"]')).toBeTruthy()
   expect(db.theme()).toEqual({mode:'light',wall:'sushifish',style:'xingli'})
   await get('button[data-wall="dust"]').onclick({preventDefault(){}})
   expect(screen.dataset.mode).toBe('dark')
   await get('#resetSkin').onclick({preventDefault(){}})
   expect(get('button[data-style="sushifish"]').getAttribute('aria-pressed')).toBe('true')
   expect(get('.deviceCard [data-lucide="waves"]')).toBeTruthy()
   expect(db.theme()).toEqual({mode:'light',wall:'sushifish',style:'sushifish'})
   await phone.openTab('home')
   emit({type:'qq',show:{kind:'回复',at:Date.now(),until:Date.now()+3000,text:'听海'}})
   expect(get('.starFace [data-lucide="waves"]')).toBeTruthy()
 }finally{db.close()}
})
async function mount(shadow,db){
 document.body.innerHTML=template.split('<body>')[1].split('</body>')[0]
 const root=shadow?document.body.appendChild(document.createElement('div')).attachShadow({mode:'open'}):document
 if(shadow)root.innerHTML=document.body.innerHTML
 let emit,saved,current
 const api=vi.fn(async(method,arg={})=>{
   switch(method){
     case 'state':return {phone:{phase:'using',held:true},display:{app:'home',action:'open',sequence:1},name:db?.name??'月光',preset:db?.preset,apps:apps.list()}
     case 'theme':return db?db.theme(arg):{wall:'mist',mode:'light',...arg}
     case 'layout':if(db)return db.shelf.layout(arg.value);throw Error(method)
     case 'footprint':return {items:[],date:'2026-12-27',offset:0}
     case 'music':return {status:'idle',results:[],favorites:[]}
     case 'album':return {total:0,items:[]}
     case 'notes':return {items:[{id:8,text:'星光',category:'日常',updated:1,tags:[]}],rev:0}
     case 'act':return {data:{name:arg.name},text:'',bytes:0,tokens:0}
     case 'bookmarks':return {items:[{id:0,title:'B 站',url:'https://m.bilibili.com/'},{id:1,title:'<img src=x>',url:'https://example.org/'}],saved,current}
     case 'read':
       if(arg.kind==='bookmark')saved=arg.do==='save'?2:undefined
       else current='公开文章'
       return {data:{kind:'page',items:[],links:[],text:'文章',title:'公开文章'},text:'',bytes:0,tokens:0}
     case 'stickers':return {rev:'v1',items:['开心','未知','未知'].map((emotion,i)=>({emotion,label:['草莓','西瓜','月饼'][i],file:'f'+i,tag:'水果'}))}
     case 'sticker-picture':return 'data:image/png;base64,AA=='
     case 'qq-tray':return Array.from({length:11},(_,i)=>'sample-'+i)
     case 'sticker-edit':return {changed:arg.files.length,rev:'v2'}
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
it('待分类直接快标，原地更新数量和版本，失败时保留选择以便重试',async()=>{
 const {get,phone,api}=await mount(true)
 await phone.openTab('stickers')
 get('#unsorted').click()
 expect(get('[data-mood="未知"]').getAttribute('aria-pressed')).toBe('true')
 expect(get('.stickerGrid').children).toHaveLength(2)
 expect(get('.fastMoods').hidden).toBe(true)
 get('.stickerTile').click()
 expect(get('.fastMoods').hidden).toBe(false)
 expect(get('.fastMoods').children).toHaveLength(10)
 api.mockRejectedValueOnce(Error('保存失败'))
 await get('[data-fast="撒娇"]').onclick({preventDefault(){}})
 expect(get('.stickerTile').getAttribute('aria-pressed')).toBe('true')
 await get('[data-fast="开心"]').onclick({preventDefault(){}})
 expect(api).toHaveBeenCalledWith('sticker-edit',{files:['f1'],rev:'v1',patch:{emotion:'开心'}})
 expect(get('.stickerCount').textContent).toContain('待分类 1')
 expect(get('.stickerGrid').children).toHaveLength(1)
 get('.stickerTile').click()
 await get('[data-fast="吃瓜"]').onclick({preventDefault(){}})
 expect(api).toHaveBeenCalledWith('sticker-edit',{files:['f2'],rev:'v2',patch:{emotion:'吃瓜'}})
 expect(get('.stickerCount').textContent).toContain('待分类 0')
 expect(get('.curtain')).toBeNull()
})
it('待分类支持一次快标多张，不改别名和标签',async()=>{
 const {get,phone,api}=await mount(false)
 await phone.openTab('stickers')
 get('#unsorted').click();get('#selectAll').click()
 await get('[data-fast="可爱"]').onclick({preventDefault(){}})
 expect(api).toHaveBeenCalledWith('sticker-edit',{files:['f1','f2'],rev:'v1',patch:{emotion:'可爱'}})
 expect(get('.fastMoods').hidden).toBe(true)
})
it('QQ 历史只加载右侧表情，缺图回退，清空历史不打断草稿',async()=>{
 const {get,emit,api}=await mount(true)
 const show={at:Date.now(),until:Date.now()+5000,kind:'发送消息',draft:true,text:'草稿'}
 api.mockResolvedValueOnce('data:image/png;base64,').mockRejectedValueOnce(Error('缺图'))
 emit({type:'qq',show:{...show,history:[{side:'left',text:'<img>',sticker:'a'},{side:'right',sticker:'b'},{side:'right',sticker:'c'}]}})
 expect(get('.qqHistory .left').textContent).toBe('<img>')
 const images=[...get('.qqHistory').querySelectorAll('img')]
 await vi.waitFor(()=>expect(images.map(img=>img.alt)).toEqual(['暂不可用','暂不可用']))
 expect(images.every(img=>!img.hasAttribute('src'))).toBe(true)
 emit({type:'qq',show})
 expect(get('.qqHistory').childElementCount).toBe(0)
 expect(get('.composer span').textContent).toBe('草稿')
 emit({type:'qq',show:null})
})
it('QQ 气泡为临时纯文本，收起后回到原页面',async()=>{
 const {get,emit}=await mount(true)
 const show={target:'群聊',text:'<img src=x>',kind:'发送消息',at:Date.now(),until:Date.now()+12000}
 emit({type:'qq',show})
 const bubble=get('.qqBubble')
 expect(get('.conversation strong').textContent).toBe('QQ 群聊')
 emit({type:'qq',show:{...show,label:'夜空茶会'}})
 expect(get('.conversation strong').textContent).toBe('夜空茶会')
 expect(get('.qqBubble')).toBe(bubble)
 expect(get('#qqStage img')).toBeNull()
 emit({type:'qq',show:null})
 expect(get('#qqStage')).toBeNull()
 expect(get('.sky')).toBeTruthy()
})
it('草稿同步到输入框且不误发，历史左右分列，正式执行后滑动选图，不重播输入',async()=>{
 const {get,emit,api}=await mount(true)
 vi.useFakeTimers()
 try{
   const show={at:Date.now(),until:Date.now()+10000,kind:'发送消息',app:'qq',target:'私聊',draft:true}
   const play=patch=>emit({type:'qq',show:{...show,...patch}})
   play({})
   expect(get('.qqPhase').textContent).toContain('正在输入')
   const input=get('.composer span')
   const history=[{side:'left',text:'你看月亮'},{side:'right',text:'真圆啊',sticker:'sticker-123456789abcdef0.png'}]
   play({text:'好',history})
   expect(get('.composer span')).toBe(input)
   expect(input.textContent).toBe('好')
   expect(get('.qqHistory .left').textContent).toContain('你看月亮')
   expect(get('.qqHistory .right').textContent).toContain('真圆啊')
   expect(get('.qqHistory .right > .qqHistoryStack > p + img')?.alt).toBe('表情')
   const ready={history,text:'好想拍下来',sticker:'sticker-123456789abcdef0.png'}
   play(ready)
   vi.advanceTimersByTime(2000)
   expect(get('.utterance').hidden).toBe(true)
   expect(get('.qqSticker')).toBeNull()
   expect(get('.composer span').textContent).toBe('好想拍下来')
   play({...ready,draft:false,done:true})
   expect(get('.composer span').textContent).toBe('好想拍下来')
   await vi.advanceTimersByTimeAsync(220)
   expect(get('.qqTray').hidden).toBe(false)
   expect(get('.qqGrid').children).toHaveLength(12)
   expect(get('.qqGrid').children[9].querySelector('img').alt).toBe('表情')
   expect(get('.qqGrid .picked')).toBeNull()
   vi.advanceTimersByTime(400)
   expect(get('.qqGrid .picked img').alt).toBe('表情')
   expect(get('.utterance').hidden).toBe(true)
   vi.advanceTimersByTime(575)
   expect(get('.qqSticker img').alt).toBe('表情')
   expect(get('.qqBubble').textContent).toBe(ready.text)
   expect(get('.qqTray').hidden).toBe(true)
   expect(api.mock.calls.filter(([method])=>method==='qq-tray')).toHaveLength(1)
   play({at:show.at+5000,text:'撤回'})
   emit({type:'qq',show:null})
   vi.advanceTimersByTime(2000)
   expect(get('#qqStage')).toBeNull()
 }finally{vi.useRealTimers()}
})
it.each([5,26,30,85,240])('QQ %i 字带表情在 1.2 秒内依次输入、选图、发送、浮出，续期不重播',async length=>{
 const {get,emit,api}=await mount(true)
 vi.useFakeTimers()
 try{
   const show={target:'私聊',kind:'发送消息',text:'月亮很圆呀'.repeat(48).slice(0,length),sticker:'sticker-123456789abcdef0.png',at:Date.now(),until:Date.now()+28000}
   const play=(patch={})=>emit({type:'qq',show:{...show,...patch}})
   play()
   const stage=get('#qqStage')
   await vi.advanceTimersByTimeAsync(120)
   const typed=get('.composer .typing').textContent
   expect(typed.length).toBeGreaterThan(0)
   expect(typed.length).toBeLessThan(show.text.length)
   expect(get('.utterance').hidden).toBe(true)
   play({done:true,label:'月亮',until:Date.now()+28000})
   expect(get('.composer .typing').textContent).toBe(typed)
   vi.advanceTimersByTime(380)
   expect(get('.composer span').textContent).toBe(show.text)
   vi.advanceTimersByTime(100)
   expect(get('.qqTray').hidden).toBe(false)
   expect(get('.utterance').hidden).toBe(true)
   const img=get('.qqTray img[alt="表情"]')
   expect(img.src).toMatch(/^data:image/)
   expect(api.mock.calls.filter(([m,a])=>m==='sticker-picture'&&a.file===show.sticker)).toHaveLength(1)
   while(Date.now()-show.at<1200&&!get('.composer b.sending'))vi.advanceTimersByTime(10)
   expect(get('.composer b').classList.contains('sending')).toBe(true)
   expect(get('.utterance').hidden).toBe(true)
   expect(Date.now()-show.at+110+170).toBeLessThanOrEqual(1200)
   const chat=get('.chatBody')
   // jsdom has no layout. A tall bubble adds 600 px of scrollable content when posted.
   Object.defineProperties(chat,{scrollHeight:{value:850},clientHeight:{value:250}})
   vi.advanceTimersByTime(110)
   expect(get('.utterance').hidden).toBe(false)
   expect(get('.qqBubble').textContent).toBe(show.text)
   expect(get('.qqSticker img')).toBe(img)
   expect(get('.qqTray').hidden).toBe(true)
   expect(get('.composer .typing')).toBeNull()
   vi.advanceTimersByTime(1200-(Date.now()-show.at))
   expect(chat.scrollTop).toBe(600)
   vi.advanceTimersByTime(26700)
   expect(get('#qqStage')).toBe(stage)
   play({at:Date.now(),until:Date.now()+28000})
   play({at:Date.now()+1,until:Date.now()+28000,sticker:undefined,text:'再见'})
   vi.advanceTimersByTime(3000)
   expect(get('#qqStage')).toBe(stage)
   expect(get('.qqSticker')).toBeNull()
   expect(get('.qqBubble').textContent).toBe('再见')
   emit({type:'qq',show:null})
   vi.advanceTimersByTime(500)
   expect(get('#qqStage')).toBeNull()
 }finally{vi.useRealTimers()}
})
it('减少动态效果时直接呈现结果，提醒不展示为已发送消息',async()=>{
 const {get,emit}=await mount(false)
 vi.stubGlobal('matchMedia',()=>({matches:true}))
 try{
   const show={kind:'设置提醒',app:'clock',done:true,at:Date.now(),until:Date.now()+28000}
   emit({type:'qq',show})
   expect(get('.conversation strong').textContent).toContain('提醒')
   expect(get('.qqBubble').textContent).toBe('设置提醒')
   expect(get('.composer').hidden).toBe(true)
   expect(get('#qqStage').textContent).not.toMatch(/送达|已发送|已设置/)
   emit({type:'qq',show:{...show,app:'qq',target:'私聊',text:'早安',kind:'发送消息',sticker:'sticker-123456789abcdef0.png'}})
   expect(get('.qqBubble').textContent).toBe('早安')
   expect(get('.qqSticker img')).toBeTruthy()
   expect(get('.qqTray').hidden).toBe(true)
   emit({type:'qq',show:{...show,app:'qq',target:'私聊',text:'未发出',draft:true,kind:'发送消息'}})
   expect(get('.utterance').hidden).toBe(true)
   expect(get('.composer .typing')).toBeNull()
   emit({type:'qq',show:null})
 }finally{vi.unstubAllGlobals()}
})
it.each([true,false])('已有开机事件时首屏可点，扩展文本安全展示，状态栏可改名 · shadow %s',async shadow=>{
 const {get,phone}=await mount(shadow)
 expect(get('.sky')?.textContent).toContain('月光')
 get('#device').click()
 expect(get('#rename input').value).toBe('月光')
 await phone.openTab('gallery')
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
it('听歌切页保留封面，停止清除迷你条，壁纸和足迹可从桌面直达',async()=>{
 const {phone,get,emit,api}=await mount(true)
 const track={bvid:'BV1234567890',title:'风声 <img>',author:'原唱'}
 emit({type:'music',data:{status:'playing',track,cover:'data:image/png;base64,AA=='}})
 expect(get('#mini b').textContent).toBe(track.title)
 await phone.openTab('album')
 expect(get('#strip').hidden).toBe(false)
 expect(get('#strip .artwork img')).toBeTruthy()
 emit({type:'music',data:{status:'idle',track:null}})
 expect(get('#strip').hidden).toBe(true)
 await phone.openTab('home')
 expect(get('.screen').querySelectorAll('#light')).toHaveLength(1)
 get('#light').click()
 expect(api).toHaveBeenCalledWith('theme',{mode:'dark'})
 get('[data-open="wallpaper"]').click()
 expect([...get('#walls .swatches').children].map(b=>b.title)).toEqual(['星璃 · 傍晚咖啡馆','苏轼鱼 · 临水窗边','液态极光','柔光','暗夜星云','鲸海'])
 await phone.openTab('footprint')
 expect(get('#timeline .dayBars').children).toHaveLength(24)
})
it('卡片和网格入口可分别点击，不因共用应用名漏绑',async()=>{
 const {phone,get}=await mount(true)
 for(const [trigger,selector] of [['.appgrid [data-open="music"]','#musicSearch'],['.appgrid [data-open="footprint"]','#timeline'],['.dock [data-open="about"]','#walls'],['#trail','#timeline'],['#mini .songLink','#musicSearch']]){
   get(trigger).click()
   await vi.waitFor(()=>expect(get(selector)).toBeTruthy(),{timeout:350})
   await phone.openTab('home')
 }
})

it('一台壳切三档、时钟缩放、输入事件触发 QQ 角标、返回清除',async()=>{
 const {get,phone}=await mount(false)
 const frame=get('.phone')
 for(const shape of ['landscape','theater','portrait']){
   await get('#rotate').onclick({preventDefault(){}})
   expect(frame.dataset.shape).toBe(shape)
 }
 for(const size of ['2','0','1']){
   await get('#scale').onclick({preventDefault(){}})
   expect(frame.dataset.size).toBe(size)
 }
 get('.screen').dispatchEvent(new CustomEvent('pocket:badge',{detail:{app:'qq',count:3}}))
 expect(get('[data-launch="qq"] .unread').textContent).toBe('3')
 get('[data-launch="qq"]').click()
 await phone.openTab('home')
 expect(get('[data-launch="qq"] .unread')).toBeNull()
})

it('QQ 角标按会话更新，变更收件人撤销旧确认，隐私状态清除草稿和身份',async()=>{
 const {get,phone,api,emit}=await mount(true)
 let id='a',masked=false,revision=0
 const send=vi.fn()
 const fallback=api.getMockImplementation()
 api.mockImplementation(async(method,arg={})=>{
   if(method==='stickers')return {items:Array.from({length:81},(_,i)=>({label:'测试'+i,file:'f'+i}))}
   if(method!=='qq-phone')return fallback(method,arg)
   if(arg.op==='send')send(arg)
   if(arg.op==='select')id=arg.id
   if(arg.op==='privacy')masked=arg.on
   return {id,account:masked?'•••':'90001',masked,connected:true,writable:!masked,count:2,revision:++revision,
    threads:['a','b'].map((id,i)=>({id,name:masked?'好友':i?'青山':'白云',kind:'好友',unread:1,number:masked?'•••':String(12345+i)})),
    messages:masked?[]:[{text:'测试正文'}]}
 })
 emit({type:'qq-update',count:2,revision})
 expect(get('[data-launch="qq"] .unread').textContent).toBe('2')
 await phone.openTab('qq')
 const click=selector=>get(selector).onclick({preventDefault(){}})
 get('#qqText').value='第一封'
 await click('#qqSend')
 expect(get('#qqConfirm')).toBeTruthy()
 await click('[data-conv="1"]')
 expect(get('#qqConfirm')).toBeNull()
 expect(get('#qqText').value).toBe('')
 await click('#qqFiles')
 expect(get('#qqPick').querySelectorAll('[data-sendimg]')).toHaveLength(10)
 for(let i=0;i<8;i++)await click('#qqNext')
 expect(get('#qqNext').disabled).toBe(true)
 get('[data-sendimg="0"]').click()
 get('#qqText').value='第二封'
 await click('#qqSend')
 await click('#qqConfirm')
 expect(send).toHaveBeenCalledWith(expect.objectContaining({id:'b',text:'第二封',file:'f80'}))
 get('#qqText').value='草稿'
 await click('#qqMask')
 expect(get('.inbox').textContent).not.toMatch(/青山|白云|90001|12345|正文/)
 expect(get('#qqText').value).toBe('')
 expect(get('#qqWrite').hidden).toBe(true)
})
