// @vitest-environment jsdom
import {expect,it,vi} from 'vitest'
import pkg from '../package.json'
import {customization} from '../web/customize.js'
import {homeScreen} from '../web/home.js'
import {browserView} from '../web/browser.js'
import {Reader} from '../src/reader.ts'
import {arcadeView} from '../web/arcade.js'
import {GameRegistry} from '../src/games.ts'
import {stickerView} from '../web/stickers.js'
import {cinemaView} from '../web/cinema.js'

const $=selector=>document.querySelector(selector)
function panel(app,api){
 document.body.innerHTML='<section><div class="wall"></div><main></main></section>'
 const screen=$('section'),view=$('main')
 screen.dataset.app=app
 return {$,screen,view,api,esc:String,icon:()=>'',drawIcons:()=>{},current:()=>true,toast:vi.fn(),
   apps:()=>[{id:'qq',name:'QQ',icon:'message-circle'}],
   scene:(_,html)=>{view.innerHTML=html},
   bind(selector,fn){
     const el=typeof selector==='string'?$(selector):selector
     if(el)el.onclick=fn
   }}
}
function personal(){
 const ui=panel('about',vi.fn(async(_,arg)=>arg.value))
 const home=homeScreen(ui)
 ui.scene('设置','<section id="personal"></section>')
 customization(ui,home).style()
 return {ui,home}
}

it('桌面商店展示当前包版本',async()=>{
 const ui=panel('store',async()=>[])
 await customization(ui,homeScreen(ui)).store(1)
 expect($('.shopHero b').textContent).toBe('口袋手机 · v'+pkg.version)
})

it('桌面换图取消时不报错，文件无效也能重选同名文件',async()=>{
 const {ui}=personal()
 const input=$('#personal [type=file]')
 const target={files:[],value:''}
 await input.onchange({target})
 expect(ui.toast).not.toHaveBeenCalled()
 target.files=[new File(['x'],'图标.txt',{type:'text/plain'})]
 target.value='图标.txt'
 await input.onchange({target})
 expect(ui.toast).toHaveBeenCalledOnce()
 expect(target.value).toBe('')
 expect(ui.api).not.toHaveBeenCalled()
})

it('桌面隐藏已固定应用后释放原槽位，再固定时自动显示',async()=>{
 const {home}=personal()
 expect($('#slot').value).toBe('0')
 await $('#hideIcon').onclick()
 expect(home.skin().hidden).toEqual(['qq'])
 expect(home.skin().dock).toEqual([null,'cinema','browser','about'])
 expect($('#slot').value).toBe('-1')
 $('#slot').value='0'
 await $('#slot').onchange({target:$('#slot')})
 expect(home.skin().hidden).toEqual([])
 expect(home.skin().dock[0]).toBe('qq')
})

const bvid='BV1234567890'
const readerWith=get=>new Reader({operation:()=>({signal:new AbortController().signal,get,close(){}})})
async function reading(params,result,read=async()=>({items:[],links:[]})){
 const ui=panel('browser',async()=>({items:[]}))
 const tool=vi.fn((_,arg)=>read(arg))
 const page=browserView({...ui,tool,openTab:()=>page.open(),active:()=>true,latest:()=>1,highlight:()=>{}},{})
 await page.follow({action:'result',sequence:1,params,page:{kind:params.kind,title:'资料',items:[],links:[],...result}})
 return tool
}

it.each([{offset:24000},{cursor:'上一批'}])('浏览器视频翻页只传关键词和新页码，清除 %o',async prior=>{
 const tool=await reading({kind:'bili',q:'飞鸟',...prior},{nextPage:3})
 await $('#moreVideo').onclick()
 expect(tool.mock.calls[0][1]).toStrictEqual({kind:'bili',q:'飞鸟',page:3})
})

it.each([{}, {sort:'time'}, {rpid:'42'}])('浏览器下一批评论沿用筛选条件 %o',async filter=>{
 const params={kind:'comments',bvid,...filter}
 const tool=await reading({...params,offset:24000},{bvid,more:'下一批'})
 await $('#moreComments').onclick()
 expect(tool).toHaveBeenCalledWith('read',{...params,cursor:'下一批'})
})

it.each(['网址','网页快照'])('浏览器兼容只返回数字位置的%s续读',async source=>{
 const text='前'.repeat(24000)+'后'.repeat(3000)+'结束'
 const reader=readerWith(async url=>({url,status:200,headers:{'content-type':'text/plain'},body:Buffer.from(text)}))
 const url={kind:'page',url:'https://example.org/',mode:'text'}
 const first=await reader.read(url)
 const params=source==='网址'?url:{kind:'page',pageRef:first.pageRef,cursor:first.projection.cursor}
 const page=source==='网址'?first:await reader.read(params)
 const tool=await reading(params,{next:page.next,text:page.text},arg=>reader.read(arg))
 await $('#nextText').onclick()
 expect(tool.mock.calls[0][1]).not.toHaveProperty('cursor')
 expect(tool.mock.calls[0][1].offset).toBe(page.next)
 expect($('.reading').textContent.length).toBe(text.length-page.next)
 expect($('.reading').textContent).toBe(text.slice(page.next))
})

it('浏览器从网页游标继续读到末尾，正文无丢字、无重叠、只下载一次',async()=>{
 const text='晨光🌅'.repeat(13000)+'结束'
 const get=vi.fn(async url=>({url,status:200,headers:{'content-type':'text/plain'},body:Buffer.from(text)}))
 const reader=readerWith(get)
 const first=await reader.read({kind:'page',url:'https://example.org/'})
 const params={kind:'page',pageRef:first.pageRef,cursor:first.projection.cursor}
 await expect(reader.read({...params,offset:0})).rejects.toThrow('cursor')
 const resumed=await reader.read(params)
 await reading(params,resumed,arg=>reader.read(arg))
 let displayed=first.projection.text+$('.reading').textContent
 for(let i=0;i<2;i++){
   await $('#nextText').onclick()
   expect($('.reading')).toBeTruthy()
   displayed+=$('.reading').textContent
 }
 expect(displayed===text).toBe(true)
 expect($('#nextText')).toBeNull()
 expect(get).toHaveBeenCalledOnce()
})

it('浏览器在第二批评论中继续阅读，不跳回第一批',async()=>{
 const requests=[]
 const get=async url=>{
   const {pathname,searchParams}=new URL(url)
   let data
   if(pathname.endsWith('/nav')){
     const image='https://example.org/'+'a'.repeat(32)+'.png'
     data={wbi_img:{img_url:image,sub_url:image}}
   }else if(pathname.endsWith('/view')){
     data={bvid,aid:1,title:'示例',pages:[{cid:1,page:1,part:'一',duration:12}]}
   }else{
     const batch=Number(searchParams.get('next'))
     requests.push(batch)
     const message=batch?'二'.repeat(25000)+'第二批末尾':'第一批'
     data={cursor:{mode:2,next:1,is_end:!!batch},replies:[{rpid:1,ctime:1,like:0,rcount:0,member:{uname:'甲'},content:{message}}]}
   }
   return {status:200,url,headers:{},body:Buffer.from(JSON.stringify({code:0,data}))}
 }
 const reader=readerWith(get)
 const params={kind:'comments',bvid,sort:'time'}
 await reading(params,await reader.read(params),arg=>reader.read(arg))
 await $('#moreComments').onclick()
 await $('#nextText').onclick()
 expect($('#results').textContent).toContain('第二批末尾')
 expect(requests).toEqual([0,1])
})

it('小游戏落子抛错后，即使没收到推送也会移除棋盘、提示并回大厅',async()=>{
 const games=new GameRegistry(vi.fn(),vi.fn())
 games.register({id:'broken',columns:2,name:'测试棋',help:'点格子',start:()=>({
   view:()=>({cells:['',''],status:'等待落子'}),move(){throw Error('内部异常')}
 })})
 games.start('broken')
 const ui=panel('arcade',vi.fn(async(_,arg)=>{
   if(arg.op==='pick')games.move(arg.cell,arg.version,arg.session)
   return {mini:games.state(),games:games.list()}
 }))
 await arcadeView(ui).open(1)
 await $('[data-tile="0"]').onclick()
 expect(games.state()).toBeUndefined()
 expect(ui.toast).toHaveBeenCalledWith(expect.stringContaining('已返回大厅'))
 expect(ui.api.mock.calls.map(([,arg])=>arg.op)).toEqual(['state','pick','state'])
 expect($('.miniGrid')).toBeNull()
 expect($('.arcade .miniCard')).toBeTruthy()
})

it.each([false,true])('表情库筛选出 101 张时，全选最多 100 张并能清空（预选末张 %s）',async preselect=>{
 const items=Array.from({length:103},(_,i)=>({file:i+'.png',emotion:i<101?'开心':'生气'}))
 const ui=panel('stickers',async method=>method==='stickers'?{items}:'')
 await stickerView(ui).open(1)
 $('[data-mood="开心"]').click()
 $('#multi').click()
 const selected=()=>document.querySelectorAll('.stickerTile[aria-pressed="true"]')
 const last=$('.stickerTile:last-child')
 if(preselect)last.click()
 $('#selectAll').click()
 expect(selected()).toHaveLength(100)
 expect(last.getAttribute('aria-pressed')).toBe(String(preselect))
 expect($('#selectAll').textContent).toBe('清空')
 $('#selectAll').click()
 expect(selected()).toHaveLength(0)
 expect($('#selectAll').textContent).toBe('全选')
 expect(ui.toast).toHaveBeenCalledOnce()
 $('[data-mood="生气"]').click()
 $('#selectAll').click()
 expect(selected()).toHaveLength(2)
 expect($('#selectAll').textContent).toBe('清空')
})

it.each(['取消触控','离屏后松手','从别页按下'])('主屏横滑不会沿用旧手势（%s）',async action=>{
 const ui=panel('home')
 const home=homeScreen({...ui,life:{home:()=>'',bindHome(){}},rename(){},companion:{refresh(){}}})
 const point=(type,clientX)=>ui.view.dispatchEvent(new MouseEvent(type,{clientX,clientY:25}))
 await home.render(1)
 if(action==='从别页按下')ui.scene('设置','')
 point('pointerdown',160)
 if(action==='取消触控')point('pointercancel',100)
 if(action==='离屏后松手'){
   ui.scene('设置','')
   point('pointerup',90)
 }
 if(action!=='取消触控')await home.render(2)
 point('pointerup',10)
 expect($('.widgetsPage').hidden).toBe(true)
 point('pointerdown',160)
 point('pointerup',10)
 expect($('.widgetsPage').hidden).toBe(false)
})

function drop(screen,files){
 const event=new Event('drop',{cancelable:true})
 if(files)Object.defineProperty(event,'dataTransfer',{value:{files}})
 screen.dispatchEvent(event)
 expect(event.defaultPrevented).toBe(true)
}

it('小电视空拖放和非视频文件不请求导入',()=>{
 const ui=panel('cinema',vi.fn())
 cinemaView(ui,{})
 drop(ui.screen)
 drop(ui.screen,[new File(['x'],'片段.mp4.txt')])
 expect(ui.api).not.toHaveBeenCalled()
 expect(ui.toast).toHaveBeenCalledWith('请选取受支持的视频文件')
})

it.each(['拖放','选取'])('小电视%s混合文件时只上传支持的 7 种视频',async method=>{
 const names=['一.MP4','二.webm','三.mkv','四.ogG','五.ogv','六.m4v','七.MOV']
 const files=['封面.png',...names,'说明.txt'].map(name=>new File(['x'],name))
 const imported=[]
 const ui=panel('cinema',async(_,arg)=>{
   if(arg.op==='import'){imported.push(arg.name);return {url:'https://example.org/upload'}}
   return {films:[],history:[],books:[],folders:[]}
 })
 const upload=vi.fn(async()=>({ok:true,json:async()=>({id:'film'})}))
 vi.stubGlobal('fetch',upload)
 try{
   await cinemaView(ui,{}).open(1)
   if(method==='拖放')drop(ui.screen,files)
   else{
     const input=$('#movieFile')
     Object.defineProperty(input,'files',{value:files})
     await input.onchange()
   }
   await vi.waitFor(()=>expect(ui.toast).toHaveBeenCalledWith('影片已加入本地片库',1100))
   expect(imported).toEqual(names)
   expect(upload.mock.calls.map(([,arg])=>arg.body.name)).toEqual(names)
 }finally{vi.unstubAllGlobals()}
})
