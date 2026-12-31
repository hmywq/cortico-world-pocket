import {notesView} from './notes.js'
import {companionView} from './buddy.js'
import {arcadeView} from './arcade.js'
import {shell,focusControls,focusSetting} from './shell.js'
import {inboxView} from './inbox.js'
import {interestsView} from './interests.js'
import {rhythmView} from './rhythm.js'
import {duel} from './sticker-tools.js'
import {homeScreen} from './home.js'
import {customization,phoneVersion} from './customize.js'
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
const reduced=()=>!!view.ownerDocument.defaultView.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const title=id=>id==='home'?'主屏幕':installed.find(app=>app.id===id)?.name??'应用'
const elastic='cubic-bezier(.22,1.35,.32,1)'
const smooth='cubic-bezier(.22,1,.36,1)'
const icon=name=>'<i data-lucide="'+name+'"></i>'
const drawIcons=()=>icons(root)
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const date=ms=>new Date(ms).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const time=ms=>new Date(ms).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'})
let active='home',phone={phase:'rest',held:false},folded=false,pinned=detached,noticeTimer,version=0,screenKey=0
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
let launchPoint
screen.addEventListener('pointerdown',e=>{
 const btn=e.target.closest('button')
 if(btn&&!btn.disabled){
   if(btn.matches('[data-open],[data-tab],#up,#device,.gesture')){
     const r=view.getBoundingClientRect()
     launchPoint={at:performance.now(),origin:(e.clientX-r.left)+'px '+(e.clientY-r.top)+'px'}
   }
   touchPoint(e.clientX,e.clientY)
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
 if($('#device').dataset.live!=='true')$('#device').title=$('#device').textContent=name
 for(const el of root.querySelectorAll('[data-name]')){
   el.textContent=name;el.classList.toggle('long',name.length>13)
 }
 if(desktop)view.ownerDocument.title=name
}
function welcome(){
 if(reduced())return
 $('.boot')?.remove()
 const boot=view.ownerDocument.createElement('div');boot.className='boot'
 boot.innerHTML=life.emblem()+'<strong data-name>'+esc(deviceName)+'</strong>'
 screen.append(boot);drawIcons()
 const anim=boot.animate([{opacity:1,transform:'scale(.97)'},{opacity:1,transform:'scale(1)',offset:.6},{opacity:0,transform:'translateY(-12px)'}],{duration:275,easing:smooth})
 anim.oncancel=anim.onfinish=()=>boot.remove()
}
if(!desktop&&!detached)for(const name of ['pointerdown','input','wheel','keydown'])root.addEventListener(name,()=>{
 if(phone.held&&Date.now()-interaction>900){interaction=Date.now();void api('touch').catch(()=>{})}
},{passive:true})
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
let cinema
const focus=focusControls(root,api,bind,state=>{takeLabel();cinema?.quiet(state.quiet)})
const backstage=()=>phone.held&&focus.state().quiet&&phone.phase!=='putting'
const takeover=()=>folded&&phone.phase!=='rest'&&phone.phase!=='putting'||backstage()
function takeLabel(){
 const label=takeover()?'展开接管':browser.watching?'关闭播放':phone.phase==='rest'||phone.phase==='putting'?'掏出手机':'放回手机'
 const span=$('#take span')
 if(span.textContent!==label)span.textContent=label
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
 takeLabel()
 onState(state)
}
let sceneMotion,lastScene
function scene(label,content,direction){
 $('#title').textContent=label
 view.innerHTML=content;view.scrollTop=0;drawIcons()
 const changed=lastScene!==screenKey
 if(content.includes('class="skeleton"'))return
 lastScene=screenKey
 if(changed&&direction!==0){
   sceneMotion?.cancel()
   const back=active==='home'
   sceneMotion=animate(view,[{transform:back?'translateY(-4px) scale(1.015)':'translateY(5px) scale(.968)',opacity:.55},
     {transform:'none',opacity:1}],back?172:222)
 }
}
function openTab(tab,manual=true,picks){
 if($('.curtain')||!['home',...installed.map(i=>i.id)].includes(tab))return
 if(!picks&&active==='cinema'&&tab==='cinema'&&cinema.visible())return
 cinema.hide()
 sceneMotion?.cancel()
 view.style.transformOrigin=manual&&launchPoint&&performance.now()-launchPoint.at<750?launchPoint.origin:'50% 45%'
 launchPoint=undefined
 companion.leave()
 stickers.disconnect()
 const key=++screenKey
 active=tab
 life.pageChange(tab)
 activity.textContent=''
 $('#up').hidden=tab==='home'
 for(const item of root.querySelectorAll('nav button'))item.setAttribute('aria-current',String(item.dataset.tab===tab))
 if(manual&&!detached&&!picks?.bvid)void api('preview-app',{app:tab}).catch(e=>toast(e.message))
 $('#source').textContent=({home:lab?'隔离沙盒':'本机手机',clock:'原生闹钟',notes:'临时便签 · 不写入记忆',browser:'手机浏览',memory:'原生记忆与交接',about:'设备名称'})[tab]??title(tab)
 scene(title(tab),'<div class="skeleton" aria-label="加载中"></div>',0)
 const app=installed.find(i=>i.id===tab)
 if(app?.web)return cinema.webApp(tab)
 if(app?.plugin)return extensionPage(key)
 return (({home:home.render,store:custom.store,cinema:cinema.open,qq:qqPage,clock:clockPage,study:studyPage,arcade:arcade.open,notes:notes.open,browser:browser.open,memory:memoryPage,stickers:stickers.open,album:life.album,music:life.music,footprint:life.footprint,about:aboutPage})[tab]??extensionPage)(key,picks).catch(e=>{
   if(key===screenKey)scene(title(tab),'<p class="card">'+esc(e.message)+'</p>')
 })
}
async function studyPage(key){
 if(installed.some(a=>a.id==='notes'))return notes.open(key)
 if(installed.some(a=>a.id==='memory'))return memoryPage(key)
 scene('口袋书房','<p class="card">在应用商店装回便签或记忆，即可翻阅之前的记录。</p>')
 companion.study('')
}
async function aboutPage(){
 const common=['iPhone 17 Pro','小米 15 Ultra','红米 K90']
 const models=data.preset==='sushifish'?['鲸海 Pro','深海 Ultra',...common]:[...common,'iQOO 15','星海 Pro']
 scene('桌面与本机',focusSetting()+'<button id="visits">'+icon('moon')+' 闲时灵感与勿扰 '+icon('chevron-right')+'</button><button id="interests">'+icon('heart')+' 她的兴趣 '+icon('chevron-right')+'</button><section id="companionPrefs" class="glass"></section><section class="glass" id="walls"></section><section id="personal" class="customize"></section><div class="deviceCard">'+life.emblem()+'<b data-name>'+esc(deviceName)+'</b><small>口袋手机 '+phoneVersion+' · Windows</small></div>'+
  '<form id="rename"><label>名称或型号<input name="name" maxlength="32" required value="'+esc(deviceName)+'"></label>'+
  '<div class="models" role="group" aria-label="快捷型号">'+models.map(name=>'<button type="button" data-model="'+name+'">'+name+'</button>').join('')+'</div>'+
  '<button class="primary" type="submit">'+icon('check')+' 保存名称</button></form>')
 focus.mount();life.wallpaper();custom.style();void companion.refresh()
 bind('#interests',()=>interestsView(ui,aboutPage))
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
 const data=rows??await api('alarms').catch(()=>({nativeUnavailable:true,items:[]}))
 if(key!==screenKey)return
 const warning=data.nativeUnavailable?'<div class="card" role="status"><p>暂时读不到原生闹钟，请检查本机控制台连接。先别重复设置。</p><button id="retryAlarms" class="primary">重新读取</button></div>':''
 scene('闹钟',(lab?'<div class="hero"><div class="orbit"></div><p>隔离演示 · 不触发真实提醒</p><h3>原生闹钟</h3><p>模拟原生设置，逐项核对落盘记录</p></div>'+
 '<form id="alarmForm"><div class="row"><input type="time" name="at" aria-label="闹钟时间" value="08:00" required><input name="note" aria-label="提醒内容" maxlength="64" value="复习高数" required></div><button class="primary">'+icon('plus')+' 模拟桌宠设置</button></form>':
 data.nativeUnavailable?'':'<p class="muted">设置、改时间或取消闹钟，请直接告诉桌宠。</p>')+warning+
 (data.nativeUnavailable&&!data.items.length?'':'<div class="listTitle">'+(lab?'本地样本':data.nativeUnavailable?'本地约片':'闹钟列表')+' · '+data.items.length+' 项</div>')+
 (data.items.map(n=>'<div class="card"><div class="row"><b class="bigtime">'+time(n.at)+'</b><span class="tag">'+(n.cinema?'约片 · 本机':n.verified?'已核对落盘':'待核实')+'</span></div><p>'+esc(n.note)+'</p><small>'+date(n.at)+(n.cinema?' · 小电视开播提醒':' · '+esc(n.id))+'</small></div>').join('')||(data.nativeUnavailable?'':'<p class="muted">还没有闹钟。</p>')))
 if(data.nativeUnavailable)bind('#retryAlarms',()=>openTab('clock',false))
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
life=lifeView({$,api,screen,view,esc,icon,drawIcons,scene,bind,toast,openTab,current:key=>key===screenKey,animate,hasApp:id=>installed.some(app=>app.id===id)})
const stickers=stickerView({$,api,screen,view,esc,icon,drawIcons,scene,bind,toast,highlight,current:key=>key===screenKey})
const qq=qqView({$,api,screen,drawIcons,icon,reduced,highlight,animate})
 const data=await api('state')
 if(data.windowNotice&&!desktop)toast(data.windowNotice,7500)
 const browser=browserView({$,api,view,desktop,tool,esc,icon,scene,bind,toast,highlight,openTab,active:()=>active==='browser',latest:()=>latest},data)
 installed=data.apps;setDevice(data.name)
 function live(label){
   const island=$('#device')
   island.dataset.live=String(!!label)
   island.title=island.textContent=label||deviceName
   let bubble=$('#liveBubble')
   if(!bubble){
     bubble=view.ownerDocument.createElement('div')
     bubble.id='liveBubble';bubble.setAttribute('role','status');bubble.setAttribute('aria-atomic','true')
     $('.appbar').after(bubble)
   }
   if(label&&bubble.textContent!==label)animate(bubble,[{opacity:.4,transform:'translateY(3px)'},{opacity:1,transform:'none'}],155)
   bubble.hidden=!label
   bubble.textContent=label||''
 }
 live(data.activity)
 await life.init(data)
 const ui={$,root,api,view,desktop,life,screen,tool,esc,icon,drawIcons,scene,bind,toast,openTab,animate,
   quiet:()=>focus.state().quiet,mirror:!desktop&&!detached,
   current:k=>k===screenKey,apps:()=>installed,rev:()=>version,revision:n=>version=n,rename:()=>setDevice(deviceName)}
 const companion=ui.companion=companionView(ui)
 const notes=notesView(ui,editPin,date),memoryPage=memoryView(ui),arcade=arcadeView(ui)
 ui.editor=notes.editor
 const shellUI=shell(ui,data),home=homeScreen(ui),custom=customization(ui,home)
 const inbox=inboxView(ui),qqPage=inbox.open
 if(data.unread)inbox.badge(data.unread)
 cinema=cinemaView(ui,shellUI)
 focus.update(data.focusGuard);focus.mount()
 await home.load()
 function navigation(){
   const nav=[['home','house','主屏幕'],...installed.filter(a=>['clock','notes','browser','memory'].includes(a.id)).map(a=>[a.id,a.icon,a.id==='browser'?'浏览':a.name])]
   $('nav').innerHTML=nav.map(([id,ic,name])=>'<button data-tab="'+id+'">'+icon(ic)+esc(name)+'</button>').join('')
   for(const [id] of nav)bind('[data-tab="'+id+'"]',()=>openTab(id))
   drawIcons()
 }
 navigation()
 $('#up').setAttribute('aria-label','返回主屏幕')
 $('#up').title='返回主屏幕'
 bind('#up',()=>openTab('home'))
 bind('#device',()=>openTab('about'))
 bind('#help',()=>$('#guide').showModal())
 bind('#pin',async()=>{editPin(!pinned);await api('pin',{pin:pinned})})
 bind('#take',async()=>{
   if(takeover())await api('window',{command:'unfold'})
   else if(browser.watching)await tool('act',{op:'close'})
   else if(phone.phase==='rest'||phone.phase==='putting')await tool('act',{op:'open'})
   else await tool('act',{op:'close'})
 })
 bind('#demo',()=>demoAlarm())
 bind('#write',async()=>{await api('demo-write');toast('已模拟原生记忆动作')})
 editPin(pinned);drawIcons()
 version=data.rev;folded=!!data.desktop?.folded;phoneUpdate(data.phone)
if(desktop)editPin(data.phone.pinned)
if(desktop&&!data.qq&&!data.badge?.star&&!focus.state().quiet&&!folded)welcome()
const isEditing=()=>!!$('.match,.pairing:focus-within,#minutes:focus,#edit, #memoryDetail, .curtain, .stickerHead.selecting, #rename input:focus,.store input:focus,.customize input:focus,.cinema input:focus,.visits,.inbox:focus-within')||!!$('#taste,#newList:focus-within')||!!$('#qqText')?.value||!!$('#rename')&&$('#rename input').value!==deviceName
async function follow(e){
 if(!e||e.sequence<=latest||detached)return
 const userSwitch=e.app==='cinema'&&e.action==='reels'
 if(!userSwitch&&(isEditing()&&!($('.match')&&e.app!=='arcade'&&e.action==='open')||pinned&&active!==e.app&&latest>0))return
 latest=e.sequence
 const action=e.action
 if(action==='tab'&&e.app===active&&view.childElementCount)return
 if(active==='home'&&e.app!=='home')highlight(title(e.app),'[data-open="'+e.app+'"]')
 if(e.app==='stickers'&&action==='pick')return openTab('stickers',false,e.files)
 if(e.app==='browser')return browser.follow(e)
 if(e.app==='cinema'&&action==='reels')return openTab('cinema',false,{room:'reels'})
 if(e.app==='cinema'&&action==='screening'&&cinema.playing(e.key))return
 if(e.app==='notes'&&e.query!=null)notes.search(e.query)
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
  life.event(e);companion.event(e);arcade.event(e)
  if(e.type==='shape')shellUI.apply(e.shape,e.scale)
  if(e.type==='layout')void home.load()
  inbox.event(e)
  if(e.type==='duel')duel(ui,e.file)
  if(e.type==='activity')live(e.label)
  cinema.event(e)
  if(e.type==='qq'&&(!e.show||active!=='qq'&&!isEditing()&&!pinned&&!detached))qq(e.show)
  if(e.type==='put')animate(screen,[{transform:'none'},{transform:'translateY(19px) scale(.95)',opacity:.55}],165)
  if(e.type==='name')setDevice(e.name)
  browser.event(e)
  if(e.type==='apps'){
    installed=e.apps;navigation()
    if(!installed.some(app=>app.id==='cinema'))cinema.release(false)
    if(active==='home'||!installed.some(a=>a.id===active))void openTab('home',false)
  }
  if(e.type==='focusGuard')focus.update(e.focusGuard)
  if(e.type==='window-state'&&typeof e.folded==='boolean'){folded=e.folded;takeLabel()}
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
