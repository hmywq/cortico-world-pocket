import {apps,phases} from '../integrations/figure-shared/pocket-prop.js'
export async function mountPhone(root,api,{lab=false,desktop=false,detached=false,icons=()=>{},onState=()=>{},listen,tab}={}) {
const $=selector=>root.querySelector(selector)
const view=$('#view')
const nav=[['home','house','首页'],['clock','alarm-clock','闹钟'],['notes','notebook-pen','便签'],['browser','globe-2','浏览'],['memory','library','记忆']]
const icon=name=>'<i data-lucide="'+name+'"></i>'
const drawIcons=()=>icons(root)
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const date=ms=>new Date(ms).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const time=ms=>new Date(ms).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'})
let active='home',phone={phase:'rest',held:false},pinned=detached,noticeTimer,version=0,screenKey=0
let watching=false,interaction=0,latest=0
const activity=root.ownerDocument.createElement('div')
activity.className='activity'
activity.setAttribute('aria-live','polite')
$('#view').before(activity)
function highlight(label,selector){
 activity.textContent=label
 const el=$(selector)
 if(!el||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return
 el.animate?.([{boxShadow:'0 0 0 2px #947ff0',backgroundColor:'#e8e1ff'},{boxShadow:'0 0 0 8px #947ff000'}],{duration:480,easing:'cubic-bezier(.23,1,.32,1)'})
}
if(!lab&&!desktop)for(const name of ['pointerdown','input','wheel','keydown'])root.addEventListener(name,()=>{
 if(phone.held&&Date.now()-interaction>900){interaction=Date.now();void api('touch').catch(()=>{})}
},{passive:true})
let lastRead,query='',archived=false,offset=0,lastParams,request=0
function toast(msg){
  $('#toast').textContent=msg;$('#toast').hidden=false
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('#toast').hidden=true,2400)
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
 const el=base.querySelector(selector)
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
 phone=state
 $('#phase').textContent=phases[state.phase]
 $('#time').textContent=time(Date.now())
 $('#measure').textContent=state.line||((state.held?'正在使用':'手机休眠')+' · '+($('#body')?.dataset.engine??'本地模式'))
 $('#take span').textContent=watching?'关闭播放':state.phase==='rest'||state.phase==='putting'?'掏出手机':'放回手机'
 onState(state)
}
function scene(label,content){
 $('#title').textContent=label
 view.innerHTML=content;view.scrollTop=0;drawIcons()
}
function openTab(tab,manual=true){
 const key=++screenKey
 active=tab
 for(const item of root.querySelectorAll('nav button'))item.setAttribute('aria-current',String(item.dataset.tab===tab))
 if(manual&&!detached){
   activity.textContent='正在查看 · '+apps[tab]
   void api('preview-app',{app:tab}).catch(e=>toast(e.message))
 }
 $('#source').textContent=({home:lab?'本地沙盒':'本机手机',clock:lab?'模拟原生接口':'原生闹钟',notes:'本地 SQLite',browser:'B 站独立播放 · 按需看一眼',memory:lab?'隔离记忆样本':'只读记忆'})[tab]
 scene(apps[tab],'<div class="muted">正在打开…</div>')
 return ({home:homePage,clock:clockPage,notes:notePage,browser:browserPage,memory:memoryPage})[tab](key).catch(e=>{
   if(key===screenKey)scene(apps[tab],'<p class="card">'+esc(e.message)+'</p>')
 })
}
async function homePage(key){
 const data=await api('notes')
 if(key!==screenKey)return
 version=data.rev
 const day=new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})
 scene('我的手机','<div class="hero"><div class="orbit"></div><p>'+day+'</p><h3>你好，主人</h3><p>今天想看点什么？</p></div>'+
 '<div class="appgrid">'+nav.slice(1).map(([id,ic],i)=>'<button data-open="'+id+'" style="--tone:'+['#e2836c','#8267d7','#448dc7','#469d8c'][i]+'">'+icon(ic)+'<strong>'+apps[id]+'</strong><small>'+['查看原生提醒','写下想法','网页与 B 站','只读翻阅'][i]+'</small></button>').join('')+'</div>'+
 '<h3 class="listTitle">最近便签</h3>'+(data.items.length?data.items.slice(0,2).map(noteRow).join(''):'<button class="entry" id="first"><strong>写下第一条便签</strong><small>可以用「高数」这样的短词来查找</small></button>'))
 for(const b of view.querySelectorAll('[data-open]'))bind('[data-open="'+b.dataset.open+'"]',()=>openTab(b.dataset.open))
 for(const n of data.items.slice(0,2))bind('#n'+n.id,async()=>{await openTab('notes');await editor(n)})
 bind('#first',async()=>{await openTab('notes');await editor()})
}
async function clockPage(key,rows){
 const data=rows??await api('alarms')
 if(key!==screenKey)return
 scene('闹钟',(lab?'<div class="hero"><div class="orbit"></div><p>隔离演示 · 不触发真实提醒</p><h3>原生闹钟</h3><p>模拟原生设置，逐项核对落盘记录</p></div>'+
 '<form id="alarmForm"><div class="row"><input type="time" name="at" aria-label="闹钟时间" value="08:00" required><input name="note" aria-label="提醒内容" maxlength="64" value="复习高数" required></div><button class="primary">'+icon('plus')+' 模拟桌宠设置</button></form>'+
 '':'<div class="syncCard"><strong>'+icon('alarm-clock')+' 同步原生闹钟</strong><p>直接告诉桌宠要提醒的时间和内容，这里会同步显示。</p></div>')+
 '<div class="listTitle">'+(lab?'本地样本':'闹钟列表')+' · '+data.items.length+' 项</div>'+
 (data.items.map(n=>'<div class="card"><div class="row"><b class="bigtime">'+time(n.at)+'</b><span class="tag">'+(n.verified?'已核对落盘':'待核实')+'</span></div><p>'+esc(n.note)+'</p><small>'+date(n.at)+' · '+esc(n.id)+'</small></div>').join('')||'<p class="muted">还没有闹钟。可以请桌宠设置提醒。</p>'))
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
 scene('便签','<form id="find"><div class="row"><input name="q" aria-label="搜索便签" placeholder="搜内容、分类、标签" value="'+esc(query)+'"><button>查找</button><button id="add" class="primary" type="button">'+icon('plus')+' 新建</button></div></form>'+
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
 '<label>分类<input name="category" maxlength="24" value="'+esc(n?.category??'未分类')+'"></label><label>标签<input name="tags" placeholder="逗号分隔" value="'+esc(n?.tags.join('，'))+'"></label>'+
 '<label><input type="checkbox" name="pinned" '+(n?.pinned?'checked':'')+'> 置顶，整理时保留</label><div class="tools"><button id="back" type="button">返回</button><button class="primary" id="save">保存便签</button>'+(n?'<button type="button" id="history">历史</button><button type="button" id="delete">删除</button>':'')+'</div></form><div id="versions"></div>')
 bind('#back',()=>openTab('notes'))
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
async function memoryPage(key){
 const data=await api('memory')
 if(key!==screenKey)return
 scene('原生记忆','<div class="syncCard"><strong>GitMem · 同步原生目录</strong><p>'+data.items.length+' 个文本条目 · 只读，点开查看</p></div>'+
 '<input id="filterMemory" aria-label="查找记忆" placeholder="按文件名或目录查找">'+
 '<div id="memoryText" class="reading" hidden></div><div id="memoryList">'+data.items.map((p,i)=>'<button class="entry" id="file'+i+'">'+icon('file-text')+' '+esc(p.split('/').pop())+'<small>'+esc(p.includes('/')?p.slice(0,p.lastIndexOf('/')):'工作区')+'</small></button>').join('')+'</div>')
 $('#filterMemory').oninput=e=>data.items.forEach((p,i)=>{$('#file'+i).hidden=!p.toLowerCase().includes(e.target.value.toLowerCase())})
 data.items.forEach((path,i)=>bind('#file'+i,async()=>{
   const d=await api('memory',{path})
   if(key!==screenKey)return
   const text=$('#memoryText')
   text.hidden=false;text.textContent=path+'\n\n'+d.content;view.scrollTop=0
 }))
}
async function browserPage(){
 scene('浏览器','<form id="lookup"><div class="row"><select name="kind" aria-label="来源"><option value="bili">B 站视频</option><option value="search">百科 / 贴吧</option><option value="page">网页正文</option><option value="info">BV 号</option></select><button class="primary" id="go">'+icon('search')+' 搜索</button></div><input name="value" placeholder="输入关键词、网址或 BV 号" aria-label="搜索或网址" required value="'+esc(lastParams?.q??lastParams?.url??lastParams?.bvid??'')+'"></form>'+
 '<div class="tools"><button type="button" id="watch" class="primary">▶ 展开播放</button><small class="muted">粘贴 BV 号或视频链接</small></div><div id="playing" class="tools" hidden></div><div id="results"></div>')
 const form=$('#lookup')
 bind('#watch',()=>{
   const selected=parseVideo(form.elements.value.value.trim())
   if(!selected)throw Error('请先粘贴 BV 号或完整的 B 站链接，也可以先搜索')
   return watch(selected.bvid,selected.page)
 })
 renderPlayer()
 if(lastParams)form.elements.kind.value=lastParams.bvid?'info':lastParams.kind
 form.onsubmit=e=>{
   e.preventDefault()
   const value=form.elements.value.value.trim()
   const selected=parseVideo(value)
   if(selected)return void browse({kind:'info',bvid:selected.bvid})
   const kind=/^https?:\/\//i.test(value)?'page':/^BV[0-9A-Za-z]{10}$/.test(value)?'info':
     form.elements.kind.value==='info'?'bili':form.elements.kind.value
   form.elements.kind.value=kind
   void browse({kind,...(kind==='page'?{url:value}:kind==='info'?{bvid:value}:{q:value})})
 }
 if(lastRead)renderReading(lastRead)
 else $('#results').innerHTML='<div class="card"><h3>一起看视频</h3><p class="muted">输入关键词搜视频，点「播放」打开带声音的独立窗口。也可粘贴 BV 号直接展开。简介、分 P、字幕和热评单独阅读。</p></div>'
}
function parseVideo(value){
 if(/^BV[0-9A-Za-z]{10}$/.test(value))return {bvid:value,page:1}
 try{
  const u=new URL(value), m=u.pathname.match(/^\/video\/(BV[0-9A-Za-z]{10})\/?$/)
  if(/^https?:$/.test(u.protocol)&&['www.bilibili.com','bilibili.com','m.bilibili.com'].includes(u.hostname)&&m)
    return {bvid:m[1],page:Number(u.searchParams.get('p')||1)}
 }catch{}
}
async function watch(bvid,page=1){
 await tool('act',{op:'play',bvid,page})
 watching=true;renderPlayer();toast('已打开独立播放窗')
}
function renderPlayer(){
 const box=$('#playing')
 if(!box)return
 box.hidden=!watching
 if(!watching){box.replaceChildren();return}
 box.innerHTML='<span class="tag">一起看</span><button id="sizeVideo">小窗 / 展开</button><button id="closeVideo">关闭播放</button><button id="peek">看一眼当前画面</button><small>单次发图给当前模型</small><div class="reading" id="seen"></div>'
 bind('#peek',async()=>{
   const data=await tool('read',{kind:'watch'})
   if($('#seen'))$('#seen').textContent=data.currentTime.toFixed(1)+' 秒 · '+data.description
 })
 bind('#sizeVideo',()=>api('video',{command:'zoom'}))
 bind('#closeVideo',async()=>{await tool('act',{op:'close'});watching=false;renderPlayer()})
}
async function browse(params){
 const seq=++request
 lastParams=params;lastRead=null
 const fields=$('#lookup').elements
 fields.value.value=params.q??params.url??params.bvid??''
 fields.kind.value=params.bvid?'info':params.kind
 $('#results').innerHTML='<div class="card">正在读取公开资料…</div>'
 $('#go').disabled=true
 try{
   const data=await tool('read',params)
   if(seq!==request||active!=='browser')return
   lastRead=data;renderReading(data)
 }catch(err){if($('#results')&&seq===request)$('#results').innerHTML='<div class="card">'+esc(err.message)+'</div>'}
 finally{if($('#go')&&seq===request)$('#go').disabled=false}
}
function renderReading(data){
 const {kind,title,text,items,bvid,links}=data
 const card=(n,i)=>'<button class="entry" id="r'+i+'"><strong>'+esc(n.title)+'</strong><small>'+esc(n.bvid?n.author+' · '+n.duration:'P'+n.page+' · 查看字幕')+'</small></button>'+((n.bvid||bvid)&&kind!=='comments'?'<button class="playItem" id="play'+i+'">▶ 播放'+(n.page?' P'+esc(n.page):'')+'</button>':'')
 $('#results').innerHTML='<h3 class="listTitle">'+esc(title)+'</h3>'+
 (bvid?'<div class="tools"><button class="primary" id="playNow">▶ 播放</button><button id="info">简介 / 分 P</button><button id="cc">字幕</button><button id="hot">热评</button></div>':'')+
 (text?'<div class="reading card">'+esc(text)+'</div>':'')+items.map(card).join('')+
 links.map((l,i)=>'<button class="entry" id="ln'+i+'">'+esc(l.id)+' · '+esc(new URL(l.url).hostname)+'</button>').join('')+
 (data.next?'<button id="nextText">继续阅读</button>':'')+(kind==='bili'&&data.nextPage?'<button id="moreVideo">下一页</button>':'')+
 (!items.length&&!text?'<div class="card">未找到内容</div>':'')
 bind('#playNow',()=>watch(bvid))
 items.forEach((n,i)=>bind('#play'+i,()=>watch(n.bvid||bvid,n.page||1)))
 bind('#info',()=>browse({kind:'info',bvid}))
 bind('#cc',()=>browse({kind:'subtitles',bvid}))
 bind('#hot',()=>browse({kind:'comments',bvid}))
 bind('#nextText',()=>browse({...lastParams,offset:data.next}))
 bind('#moreVideo',()=>browse({...lastParams,page:data.nextPage}))
 links.forEach((l,i)=>bind('#ln'+i,()=>browse({kind:'page',url:l.url})))
 items.forEach((n,i)=>bind('#r'+i,()=>browse(n.bvid?{kind:'info',bvid:n.bvid}:{kind:'subtitles',bvid,cid:n.cid})))
 view.scrollTop=0
}
 $('nav').innerHTML=nav.map(([id,ic,name])=>'<button data-tab="'+id+'">'+icon(ic)+name+'</button>').join('')
 for(const [id] of nav)bind('[data-tab="'+id+'"]',()=>openTab(id))
 bind('#help',()=>$('#guide').showModal())
 bind('#float',()=>window.open('/?detail=1&app='+active,'_blank','popup,noopener,width=410,height=760'))
 bind('#pin',async()=>{editPin(!pinned);await api('pin',{pin:pinned})})
 bind('#take',async()=>{
   if(watching)await tool('act',{op:'close'})
   else if(phone.phase==='rest'||phone.phase==='putting')await tool('act',{op:'open'})
   else await tool('act',{op:'close'})
 })
 bind('#demo',()=>demoAlarm())
 bind('#write',async()=>{await api('demo-write');if(!pinned)await openTab('notes',false);toast('模拟原生记录动作，不复制记忆内容')})
 editPin(pinned);drawIcons()
 const data=await api('state');version=data.rev;watching=!!data.video;phoneUpdate(data.phone)
if(desktop)editPin(data.phone.pinned)
async function follow(e){
 if(lab||!e||e.sequence<=latest||$('#edit'))return
 latest=e.sequence
 const action=e.action
 if(e.app==='browser'){
   if(e.params){lastParams=e.params;lastRead=e.page??null}
   if(action==='play'&&e.bvid){lastParams={kind:'info',bvid:e.bvid};lastRead=null}
   if(active!=='browser'||e.params||action==='play')await openTab('browser',false)
   if(active!=='browser'||e.sequence!==latest)return
   const q=String(e.params?.q??e.params?.bvid??e.params?.url??'').slice(0,100)
   if(action==='loading'){
     $('#results').innerHTML='<div class="card progress">正在读取…</div>'
     highlight('正在查找 · '+q,'#go')
   }else if(action==='result')highlight((e.page?.items?.length?'找到 '+e.page.items.length+' 项':'正在阅读')+' · '+(q||e.page.title),'#r0, #results')
   else if(action==='error'){$('#results').textContent=e.label;highlight('暂时未能读取','#lookup')}
   else if(action==='play')highlight('陪你看 · '+(e.label||e.bvid)+' · P'+e.part,'#watch')
   else if(action==='watch')highlight('正在看这一帧…','#peek')
   else if(action==='seen'){if($('#seen'))$('#seen').textContent=e.label;highlight('已看过这一帧','#seen')}
   else highlight('打开浏览器','[data-tab="browser"]')
   return
 }
 if(e.app==='notes'&&e.query!=null){query=e.query;offset=0}
 if(active!==e.app||!['tab','open'].includes(action))await openTab(e.app,false)
 if(e.sequence!==latest||active!==e.app)return
 const hint={home:'打开手机',clock:'同步原生闹钟',notes:action==='save'?'记下一条速记':'查看便签',memory:'查阅 GitMem · 原生记忆'}
 const row=e.id&&$('#n'+e.id)
 if(row)row.scrollIntoView({block:'nearest'})
 highlight((hint[e.app]||'查看手机')+(e.query?' · '+e.query:''),row?'#n'+e.id:'[data-tab="'+e.app+'"]')
}
listen(e=>{
  if(e.type==='phone')phoneUpdate(e.state)
  if(e.type==='video'){watching=e.open;renderPlayer();phoneUpdate(phone)}
  if(e.type==='receipt')showReceipt(e)
  if(!lab&&e.type==='alarms'&&!$('#edit')){
    active='clock'
    for(const item of root.querySelectorAll('nav button'))item.setAttribute('aria-current',String(item.dataset.tab==='clock'))
    $('#source').textContent='原生闹钟'
    void clockPage(++screenKey,e)
  }
  if(e.type==='display')void follow(e).catch(err=>toast(err.message))
  if(e.type==='phone'&&!$('#edit')&&!detached&&pinned!==e.state.pinned)editPin(e.state.pinned)
})
if(data.display&&!lab)await follow(data.display)
else await openTab(nav.some(n=>n[0]===tab)?tab:'home',false)
return {state:()=>phone,refresh:()=>phoneUpdate(phone),openTab}
}
