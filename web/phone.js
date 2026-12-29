import {shell} from './shell.js'
import {inboxView} from './inbox.js'
import {rhythmView} from './rhythm.js'
import {duel} from './sticker-tools.js'
import {homeScreen} from './home.js'
import {customization} from './customize.js'
import {cinemaView} from './cinema.js'
import {browserView} from './browser.js'
import {lifeView} from './life.js'
import {memoryView} from './memory.js'
import {stickerView,qqView} from './stickers.js'
import {phases} from '../integrations/figure-shared/pocket-prop.js'
export async function mountPhone(root,api,{lab=false,desktop=false,detached=false,icons=()=>{},onState=()=>{},listen,tab}={}) {
const $=selector=>root.querySelector(selector)
const view=$('#view')
let installed=[],deviceName='',previousPoint
const screen=$('.screen')
const statusTime=$('#time')
let life
function tick(){
 if(!statusTime.isConnected)return
 life?.clock()
 statusTime.textContent=new Date().toTimeString().slice(0,5)
 setTimeout(tick,60000-Date.now()%60000)
}
tick()
const reduced=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const title=id=>id==='home'?'主屏幕':installed.find(app=>app.id===id)?.name??'应用'
const elastic='cubic-bezier(.22,1.35,.32,1)'
const smooth='cubic-bezier(.23,1,.32,1)'
const icon=name=>'<i data-lucide="'+name+'"></i>'
const drawIcons=()=>icons(root)
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const date=ms=>new Date(ms).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const time=ms=>new Date(ms).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'})
let active='home',phone={phase:'rest',held:false},pinned=detached,noticeTimer,version=0,screenKey=0
let interaction=0,latest=0
const activity=view.ownerDocument.createElement('div')
activity.className='activity'
activity.setAttribute('aria-live','polite')
$('#view').before(activity)
function animate(el,keys,duration=230,easing=smooth){
 if(!reduced())return el?.animate?.(keys,{duration,easing})
}
function touchPoint(x,y,pet=false){
 if(reduced()||!screen.animate)return
 const {left,top}=screen.getBoundingClientRect()
 const point={x:x-left,y:y-top}
 const dot=view.ownerDocument.createElement('div')
 const quick=pet&&!!$('#qqStage')
 dot.className='touchDot'+(pet?' pet':'')+(quick?' quick':'')
 dot.style.left=point.x+'px';dot.style.top=point.y+'px'
 screen.append(dot)
 const last=previousPoint
 if(pet){
   if(last&&Date.now()-last.time<6000){
     const dx=point.x-last.x,dy=point.y-last.y
     const trail=dot.appendChild(view.ownerDocument.createElement('b'))
     trail.style.width=Math.min(160,Math.hypot(dx,dy))+'px'
     trail.style.transform='rotate('+Math.atan2(dy,dx)+'rad)'
   }
   previousPoint={...point,time:Date.now()}
 }
 const anim=dot.animate([{opacity:1},{opacity:1,offset:.43},{opacity:0}],{duration:quick?290:pet?740:380})
 anim.oncancel=anim.onfinish=()=>dot.remove()
}
screen.addEventListener('pointerdown',e=>{
 const btn=e.target.closest('button')
 if(btn&&!btn.disabled){
   touchPoint(e.clientX,e.clientY)
   animate(btn.querySelector('.tile'),[{transform:'scale(.93)'},{transform:'scale(1.08,.96)'},{transform:'none'}],255)
 }
},{passive:true})
function highlight(label,selector){
 activity.textContent=label
 const el=$(selector)
 if(!el||reduced()||!el.getClientRects().length)return
 const rect=el.getBoundingClientRect()
 touchPoint(rect.left+rect.width*.5,rect.top+rect.height*.5,true)
 animate(el,[{transform:'scale(.94)'},{transform:'scale(1.04)'},{transform:'none'}],270)
}
function setDevice(name){
 const input=$('#rename input')
 if(input&&input.value===deviceName){
   input.value=name
   input.oninput?.()
 }
 deviceName=name
 $('#device').textContent=name;$('#device').title=name
 for(const el of root.querySelectorAll('[data-name]')){
   el.textContent=name;el.classList.toggle('long',name.length>13)
 }
 if(desktop)view.ownerDocument.title=name
}
function welcome(){
 if(reduced())return
 $('.boot')?.remove()
 const boot=view.ownerDocument.createElement('div');boot.className='boot'
 boot.innerHTML=icon('orbit')+'<strong data-name>'+esc(deviceName)+'</strong>'
 screen.append(boot);drawIcons()
 const anim=boot.animate([{opacity:1,transform:'scale(.97)'},{opacity:1,transform:'scale(1)',offset:.6},{opacity:0,transform:'translateY(-12px)'}],{duration:660})
 anim.oncancel=anim.onfinish=()=>boot.remove()
}
if(!desktop&&!detached)for(const name of ['pointerdown','input','wheel','keydown'])root.addEventListener(name,()=>{
 if(phone.held&&Date.now()-interaction>900){interaction=Date.now();void api('touch').catch(()=>{})}
},{passive:true})
let query='',archived=false,offset=0
function toast(msg,ms=2600){
  $('#toast').textContent=msg;$('#toast').hidden=false
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('#toast').hidden=true,ms)
}
function showReceipt(e) {
  $('#cost').textContent=e.bytes+' 字节 · 约 '+e.tokens+' Token'
  $('#json').textContent=e.text
}
async function tool(method,arg){
 const reply=await api(method,arg)
 showReceipt(reply)
 if(reply.failed)throw Error(reply.data.error)
 if(typeof reply.data.rev==='number')version=reply.data.rev
 return reply.data
}
function bind(selector,fn,base=root){
 const el=typeof selector==='string'?base.querySelector(selector):selector
 if(el)el.onclick=async e=>{
   e.preventDefault()
   if(el.disabled)return
   el.disabled=true
   try{await fn(e)}catch(err){toast(err.message)}finally{el.disabled=false}
 }
}
function editPin(next){
 pinned=next
 $('#pin').setAttribute('aria-pressed',String(pinned))
 $('#pin span').textContent=pinned?'已固定':'固定'
}
function phoneUpdate(state){
 if(state.phase==='drawing'&&!phone.held&&!desktop){
   welcome()
   animate(screen,[{transform:'translateY(28px) scale(.94)',opacity:.4},{transform:'none',opacity:1}],280,elastic)
 }
 if(state.phase==='putting'&&phone.phase!=='putting'){
   animate(screen,[{transform:'none'},{transform:'translateY(18px) scale(.96)',opacity:.4}],190)
 }
 phone=state
 $('#phase').textContent=phases[state.phase]
 $('#measure').textContent=state.line||((state.held?'正在使用':'手机休眠')+' · '+($('#body')?.dataset.engine??'本地模式'))
 $('#take span').textContent=browser.watching?'关闭播放':state.phase==='rest'||state.phase==='putting'?'掏出手机':'放回手机'
 onState(state)
}
function scene(label,content,direction=1){
 $('#title').textContent=label
 view.innerHTML=content;view.scrollTop=0;drawIcons()
 if(direction)animate(view,[{transform:'scale('+(direction===1?.945:1.035)+')',opacity:.25},{transform:'none',opacity:1}],220)
}
function openTab(tab,manual=true,picks){
 if($('.curtain')||!['home',...installed.map(i=>i.id)].includes(tab))return
 if(active==='cinema'&&tab!=='cinema')cinema.release()
 stickers.disconnect()
 const key=++screenKey
 active=tab
 life.pageChange(tab)
 activity.textContent=''
 $('#up').hidden=tab==='home'
 bind('#up',()=>openTab('home'))
 for(const item of root.querySelectorAll('nav button'))item.setAttribute('aria-current',String(item.dataset.tab===tab))
 if(manual&&!detached&&!picks?.bvid)void api('preview-app',{app:tab}).catch(e=>toast(e.message))
 $('#source').textContent=({home:lab?'隔离沙盒':'本机手机',clock:'原生闹钟',notes:'临时便签 · 不写入记忆',browser:'手机浏览',memory:'原生记忆与交接',about:'设备名称'})[tab]??title(tab)
 scene(title(tab),'<div class="skeleton" aria-label="加载中"></div>',0)
 const app=installed.find(i=>i.id===tab)
 if(app?.web)return cinema.webApp(tab)
 if(app?.plugin)return extensionPage(key)
 return (({home:home.render,store:custom.store,cinema:cinema.open,qq:qqPage,clock:clockPage,notes:notePage,browser:browser.open,memory:memoryPage,stickers:stickers.open,album:life.album,music:life.music,footprint:life.footprint,about:aboutPage})[tab]??extensionPage)(key,picks).catch(e=>{
   if(key===screenKey)scene(title(tab),'<p class="card">'+esc(e.message)+'</p>')
 })
}
async function aboutPage(){
 const models=['iPhone 17 Pro','小米 15 Ultra','红米 K90','iQOO 15','星海 Pro']
 scene('桌面与本机','<button id="visits">'+icon('moon')+' 主动逛手机与勿扰 '+icon('chevron-right')+'</button><section class="glass" id="walls"></section><section id="personal" class="customize"></section><div class="deviceCard">'+icon('orbit')+'<b data-name>'+esc(deviceName)+'</b><small>口袋手机 · Windows</small></div>'+
  '<form id="rename"><label>名称或型号<input name="name" maxlength="32" required value="'+esc(deviceName)+'"></label>'+
  '<div class="models" role="group" aria-label="快捷型号">'+models.map(name=>'<button type="button" data-model="'+name+'">'+name+'</button>').join('')+'</div>'+
  '<button class="primary" type="submit">'+icon('check')+' 保存名称</button></form>')
 life.wallpaper();custom.style()
 bind('#visits',()=>rhythmView(ui,aboutPage))
 const form=$('#rename')
 const input=form.elements.name,presets=form.querySelectorAll('[data-model]')
 const mark=()=>{for(const b of presets)b.setAttribute('aria-pressed',String(input.value===b.dataset.model))}
 for(const b of presets)b.onclick=()=>{input.value=b.dataset.model;mark()}
 input.oninput=mark;mark()
 form.onsubmit=async e=>{
   e.preventDefault()
   const button=form.querySelector('[type="submit"]')
   if(button.disabled)return
   button.disabled=true
   try{
     const data=await tool('act',{op:'rename',name:form.elements.name.value})
     setDevice(data.name);input.value=data.name;mark()
     animate($('#device'),[{transform:'scale(.94)'},{transform:'scale(1.06)'},{transform:'none'}],260)
     toast('已更名为 '+data.name,1400)
   }catch(e){toast(e.message)}finally{button.disabled=false}
 }
}
async function extensionPage(key){
 const app=active
 const page=await api('app-page',{app})
 if(key!==screenKey)return
 scene(title(app),'<div class="card"><h3>'+esc(page.title)+'</h3><p class="reading">'+esc(page.text)+'</p></div>'+
 page.actions.map((a,i)=>'<div class="row">'+(a.input?'<input id="q'+i+'" aria-label="'+esc(a.input)+'" placeholder="'+esc(a.input)+'" maxlength="180">':'')+'<button id="op'+i+'" class="primary">'+esc(a.label)+'</button></div>').join(''))
 page.actions.forEach((a,i)=>bind('#op'+i,async()=>{
   await tool('app-action',{app,op:a.op,args:a.input?{q:$('#q'+i).value}:{}})
   if(key===screenKey)await extensionPage(key)
 }))
}
async function clockPage(key,rows){
 const data=rows??await api('alarms')
 if(key!==screenKey)return
 scene('闹钟',(lab?'<div class="hero"><div class="orbit"></div><p>隔离演示 · 不触发真实提醒</p><h3>原生闹钟</h3><p>模拟原生设置，逐项核对落盘记录</p></div>'+
 '<form id="alarmForm"><div class="row"><input type="time" name="at" aria-label="闹钟时间" value="08:00" required><input name="note" aria-label="提醒内容" maxlength="64" value="复习高数" required></div><button class="primary">'+icon('plus')+' 模拟桌宠设置</button></form>'+
 '':'')+
 '<div class="listTitle">'+(lab?'本地样本':'闹钟列表')+' · '+data.items.length+' 项</div>'+
 (data.items.map(n=>'<div class="card"><div class="row"><b class="bigtime">'+time(n.at)+'</b><span class="tag">'+(n.cinema?'约片 · 本机':n.verified?'已核对落盘':'待核实')+'</span></div><p>'+esc(n.note)+'</p><small>'+date(n.at)+(n.cinema?' · 小电视开播提醒':' · '+esc(n.id))+'</small></div>').join('')||'<p class="muted">还没有闹钟。可以请桌宠设置提醒。</p>'))
 if(lab)$('#alarmForm').onsubmit=async e=>{
  e.preventDefault()
  const btn=e.currentTarget.querySelector('button');btn.disabled=true
  try{await demoAlarm(Object.fromEntries(new FormData(e.currentTarget)))}catch(err){toast(err.message)}finally{btn.disabled=false}
 }
}
async function demoAlarm(a={}){
 const data=await tool('demo-alarm',a)
 if(!pinned||active==='clock'){
   if(active!=='clock')return openTab('clock',false)
   await clockPage(screenKey,data)
 }else toast('已核对沙盒闹钟')
}
function noteRow(n){return '<button id="n'+n.id+'" class="entry">'+(n.pinned?'<span class="pinmark">'+icon('pin')+'</span>':'')+'<strong>'+esc(n.text.slice(0,50))+'</strong><small>'+date(n.updated)+' · '+esc(n.category)+' '+esc(n.tags.map(t=>'#'+t).join(' '))+'</small></button>'}
async function notePage(key){
 const d=await api('notes',{q:query,archived,offset})
 if(key!==screenKey)return
 version=d.rev
 scene('轻量便签','<small class="boundary">随手记 · 不写入长期记忆</small><form id="find"><div class="row"><input name="q" aria-label="搜索便签" placeholder="搜索便签…" value="'+esc(query)+'"><button>查找</button><button id="add" class="primary" type="button">'+icon('plus')+' 新建</button></div></form>'+
 '<div class="tools"><button id="latest" class="'+(!archived?'active':'')+'">时间线</button><button id="archived" class="'+(archived?'active':'')+'">已归档</button><button id="organize">'+icon('archive')+'一键整理</button>'+(d.undo?'<button id="undo">撤销</button>':'')+'</div>'+
 (d.items.map(noteRow).join('')||'<p class="card muted">这里暂时没有便签。</p>')+
 '<div class="tools">'+(offset?'<button id="prev">上一页</button>':'')+(d.items.length===50?'<button id="next">下一页</button>':'')+'<button id="md">导出 Markdown</button><button id="jsonFile">JSON</button></div>')
 $('#find').onsubmit=e=>{e.preventDefault();query=e.target.elements.q.value;offset=0;void openTab('notes').catch(e=>toast(e.message))}
 bind('#latest',()=>{archived=false;offset=0;return openTab('notes')})
 bind('#archived',()=>{archived=true;offset=0;return openTab('notes')})
 bind('#prev',()=>{offset-=50;return openTab('notes')})
 bind('#next',()=>{offset+=50;return openTab('notes')})
 for(const n of d.items)bind('#n'+n.id,()=>editor(n))
 bind('#add',()=>editor())
 bind('#organize',async()=>{
   const plan=await api('preview')
   if(!plan.items.length)return toast('没有可整理的便签')
   const labels=Object.groupBy(plan.items,i=>i.category)
   scene('整理预览','<p class="card">将归档全部 '+plan.items.length+' 条未置顶便签。已有分类保留，未分类的按关键词归类。可撤销最近一次整理。</p>'+
    Object.entries(labels).map(([name,items])=>'<p class="card">'+esc(name)+' · '+items.length+' 条</p>').join('')+
    '<div class="tools"><button id="back">返回</button><button class="primary" id="confirm">确认批量归档</button></div>')
   bind('#back',()=>openTab('notes'))
   bind('#confirm',async()=>{await api('organize',{op:'archive',rev:plan.rev,requestId:crypto.randomUUID(),confirm:true});archived=true;query='';offset=0;await openTab('notes');toast('已归档，可撤销')})
 })
 bind('#undo',async()=>{await api('organize',{op:'undo',requestId:crypto.randomUUID(),rev:d.rev});archived=false;query='';offset=0;await openTab('notes');toast('已撤销整理')})
 const download=async format=>{
   const link=document.createElement('a')
   link.href=URL.createObjectURL(new Blob([await api('export',{format})],{type:'text/plain;charset=utf-8'}))
   link.download='口袋便签.'+format;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
 }
 bind('#md',()=>download('md'));bind('#jsonFile',()=>download('json'))
}
async function editor(n){
 const rev=version
 editPin(true)
 scene(n?'编辑便签':'新建便签','<form id="edit"><label>内容<textarea name="text" rows="5" required maxlength="6000" placeholder="记下今天想做的事…">'+esc(n?.text)+'</textarea></label>'+
 (n?.photo?'<button type="button" id="attached">'+icon('image')+' 查看关联照片</button>':'')+
 '<label>分类<input name="category" maxlength="24" value="'+esc(n?.category??'未分类')+'"></label><label>标签<input name="tags" placeholder="逗号分隔" value="'+esc(n?.tags.join('，'))+'"></label>'+
 '<label><input type="checkbox" name="pinned" '+(n?.pinned?'checked':'')+'> 置顶，整理时保留</label><div class="tools"><button id="back" type="button">返回</button><button class="primary" id="save">保存便签</button>'+(n?'<button type="button" id="history">历史</button><button type="button" id="delete">删除</button>':'')+'</div></form><div id="versions"></div>')
 bind('#back',()=>openTab('notes'))
 bind('#attached',()=>life.preview(n.photo))
 const form=$('#edit')
 form.onsubmit=async e=>{
   e.preventDefault();$('#save').disabled=true
   const a=Object.fromEntries(new FormData(form))
   try{
    await tool('act',{op:'save',rev,requestId:crypto.randomUUID(),id:n?.id,text:a.text,category:a.category,tags:a.tags.split(/[,，]/).map(t=>t.trim()).filter(Boolean),pinned:!!a.pinned})
    archived=!!n?.archived;query='';offset=0;await openTab('notes');toast('已保存到本地')
   }catch(err){toast(err.message)}finally{if($('#save'))$('#save').disabled=false}
 }
 bind('#history',async()=>{
   const history=await api('history',{id:n.id})
   $('#versions').innerHTML=history.map(v=>'<div class="card"><small>'+date(v.updated)+'</small><p>'+esc(v.text)+'</p></div>').join('')||'<small>暂无旧版本</small>'
 })
 bind('#delete',async()=>{
   if($('#delete').textContent!=='确认删除'){$('#delete').textContent='确认删除';return}
   await api('organize',{op:'delete',id:n.id,rev,requestId:crypto.randomUUID()})
   await openTab('notes')
 })
}
life=lifeView({$,api,screen,view,esc,icon,drawIcons,scene,bind,toast,openTab,current:key=>key===screenKey,animate})
const memoryPage=memoryView({$,api,screen,view,esc,icon,drawIcons,scene,bind,toast,current:key=>key===screenKey})
const stickers=stickerView({$,api,screen,view,esc,icon,drawIcons,scene,bind,toast,highlight,current:key=>key===screenKey})
const qq=qqView({$,api,screen,drawIcons,icon,reduced,highlight,animate})
 const data=await api('state')
 if(data.windowNotice&&!desktop)toast(data.windowNotice,7500)
 const browser=browserView({$,api,view,desktop,tool,esc,icon,scene,bind,toast,highlight,openTab,active:()=>active==='browser',latest:()=>latest},data)
 installed=data.apps;setDevice(data.name)
 await life.init(data)
 const ui={$,root,api,view,desktop,life,screen,tool,esc,icon,drawIcons,scene,bind,toast,openTab,animate,
   current:k=>k===screenKey,apps:()=>installed,editor,revision:n=>version=n,rename:()=>setDevice(deviceName)}
 const shellUI=shell(ui,data),home=homeScreen(ui),custom=customization(ui,home)
 const inbox=inboxView(ui),qqPage=inbox.open
 if(data.unread)inbox.badge(data.unread)
 const cinema=cinemaView(ui,shellUI)
 await home.load()
 function navigation(){
   const nav=[['home','house','首页'],...installed.filter(a=>['clock','notes','browser','memory'].includes(a.id)).map(a=>[a.id,a.icon,a.id==='browser'?'浏览':a.name])]
   $('nav').innerHTML=nav.map(([id,ic,name])=>'<button data-tab="'+id+'">'+icon(ic)+esc(name)+'</button>').join('')
   for(const [id] of nav)bind('[data-tab="'+id+'"]',()=>openTab(id))
   drawIcons()
 }
 navigation()
 bind('#device',()=>openTab('about'))
 bind('#help',()=>$('#guide').showModal())
 bind('#pin',async()=>{editPin(!pinned);await api('pin',{pin:pinned})})
 bind('#take',async()=>{
   if(browser.watching)await tool('act',{op:'close'})
   else if(phone.phase==='rest'||phone.phase==='putting')await tool('act',{op:'open'})
   else await tool('act',{op:'close'})
 })
 bind('#demo',()=>demoAlarm())
 bind('#write',async()=>{await api('demo-write');toast('已模拟原生记忆动作')})
 editPin(pinned);drawIcons()
 version=data.rev;phoneUpdate(data.phone)
if(desktop)editPin(data.phone.pinned)
if(desktop){
 animate(screen,[{transform:'translateY(24px) scale(.94)',opacity:.55},{transform:'none',opacity:1}],275,elastic)
 if(!data.qq&&!data.badge?.star)welcome()
}
const isEditing=()=>!!$('#edit, #memoryDetail, .curtain, .stickerHead.selecting, #rename input:focus,.store input:focus,.customize input:focus,.cinema input:focus,.visits,.inbox:focus-within')||!!$('#qqText')?.value||!!$('#rename')&&$('#rename input').value!==deviceName
async function follow(e){
 if(!e||e.sequence<=latest||isEditing()||detached||pinned&&active!==e.app&&latest>0)return
 latest=e.sequence
 const action=e.action
 if(action==='tab'&&e.app===active&&view.childElementCount)return
 if(active==='home'&&e.app!=='home')highlight(title(e.app),'[data-open="'+e.app+'"]')
 if(e.app==='stickers'&&action==='pick')return openTab('stickers',false,e.files)
 if(e.app==='browser')return browser.follow(e)
 if(e.app==='cinema'&&action==='reels')return openTab('cinema',false,{room:'reels'})
 if(e.app==='cinema'&&action==='screening'&&cinema.playing(e.key))return
 if(e.app==='notes'&&e.query!=null){query=e.query;offset=0}
 if(!view.childElementCount||active!==e.app||!['tab','open'].includes(action))await openTab(e.app,false)
 if(e.sequence!==latest||active!==e.app)return
 const hint={home:'打开手机',clock:'同步原生闹钟',notes:action==='save'?'记下一条速记':'查看便签',memory:'查阅 GitMem · 原生记忆'}
 const row=e.id&&$('#n'+e.id)
 if(row)row.scrollIntoView({block:'nearest'})
 const target=row?'#n'+e.id:e.app==='memory'?'.journal':e.app==='about'?'#device':$('[data-tab="'+e.app+'"]')?'[data-tab="'+e.app+'"]':'#title'
 highlight(hint[e.app]||title(e.app),target)
}
listen(e=>{
  if(e.type==='window-error')toast(e.message,7500)
  life.event(e)
  if(e.type==='shape')shellUI.apply(e.shape,e.scale)
  if(e.type==='layout')void home.load()
  inbox.event(e)
  if(e.type==='duel')duel(ui,e.file)
  if(e.type==='music'||e.type==='cowatch'){
    const label=e.enabled?'正在陪看':e.data?.track?.title
    $('#device').title=label||deviceName
    $('#device').textContent=label?'♫ '+label:deviceName
  }
  cinema.event(e)
  if(e.type==='qq'&&(!e.show||active!=='qq'&&!isEditing()&&!pinned&&!detached))qq(e.show)
  if(e.type==='put')animate(screen,[{transform:'none'},{transform:'translateY(19px) scale(.95)',opacity:.55}],165)
  if(e.type==='name')setDevice(e.name)
  browser.event(e)
  if(e.type==='apps'){
    installed=e.apps;navigation()
    if(active==='home'||!installed.some(a=>a.id===active))void openTab('home',false)
  }
  if(e.type==='phone')phoneUpdate(e.state)
  if(e.type==='video')phoneUpdate(phone)
  if(e.type==='receipt')showReceipt(e)
  if(!lab&&e.type==='alarms'&&!isEditing()&&active==='clock'){
    active='clock'
    for(const item of root.querySelectorAll('nav button'))item.setAttribute('aria-current',String(item.dataset.tab==='clock'))
    $('#source').textContent='原生闹钟'
    void clockPage(++screenKey,e)
  }
  if(e.type==='display')void follow(e).catch(err=>toast(err.message))
  if(e.type==='phone'&&!$('#edit')&&!detached&&pinned!==e.state.pinned)editPin(e.state.pinned)
})
if(data.qq&&!pinned&&!detached)qq(data.qq)
if(data.display&&!detached)await follow(data.display)
else await openTab(installed.some(n=>n.id===tab)?tab:'home',false)
return {state:()=>phone,refresh:()=>phoneUpdate(phone),openTab}
}
