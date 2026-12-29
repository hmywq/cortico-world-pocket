import {modes} from './watch.js'
export function browserView({$,api,view,desktop,tool,esc,icon,scene,bind,toast,highlight,openTab,active,latest},data){
let lastRead,lastParams,request=0
let mode=data.cowatch?.mode||'quiet',together=mode==='together',watching=!!data.video
async function go(url){
 if(!url)throw Error('请先填写完整网址')
 toast('正在打开手机网页')
 const res=await tool('read',{kind:'go',url})
 if(res.notice)toast(res.notice)
}
let bookRequest=0
async function refreshBooks(){
 const box=$('#books')
 if(!box)return
 const seq=++bookRequest
 const {items,current,saved}=await api('bookmarks')
 if(!box.isConnected||seq!==bookRequest)return
 box.innerHTML='<div class="row"><strong>我的收藏</strong><button id="saveBook" '+(!current?'disabled':'')+' title="'+esc(current||'打开公开页面或视频后可收藏')+'">'+
   (saved?'★ 取消收藏':watching?'☆ 收藏视频':'☆ 收藏此页')+'</button></div><div class="bookStrip">'+
   items.map(b=>'<button data-book="'+b.id+'" '+(!b.id?'id="openBili"':'')+' title="'+esc(b.title)+'">'+esc(b.title)+'</button>').join('')+'</div>'
 bind('#saveBook',async()=>{
   await tool('read',saved?{kind:'bookmark',do:'remove',id:saved}:{kind:'bookmark',do:'save'})
   await refreshBooks()
   toast(saved?'已取消收藏':'已加入我的收藏',1200)
 })
 for(const b of items)bind('[data-book="'+b.id+'"]',()=>{
   const video=parseVideo(b.url)
   if(desktop)return tool('read',{kind:'bookmark',do:'open',id:b.id})
   if(video&&video.page>1)return watch(video.bvid,video.page)
   return browse(video?{kind:'info',bvid:video.bvid}:{kind:'page',url:b.url})
 })
}
async function browserPage(){
 const mobile=desktop?'<div class="quick"><button id="openDouyin">看抖音</button><button id="openWeb">打开网址</button></div>':'<small class="muted">此处可查资料、看图和读 PDF，竖屏浏览请用 Windows 手机。</small>'
 scene('浏览器','<section id="books" aria-label="我的收藏"></section>'+mobile+'<form id="lookup"><div class="row"><select name="kind" aria-label="来源"><option value="bili">B 站视频</option><option value="search">五站查梗</option><option value="page">网页 / 图片 / PDF</option><option value="visual">网页画面</option><option value="info">BV 号</option></select><button class="primary" id="go">'+icon('search')+' 搜索</button></div><input name="value" placeholder="输入关键词、网址或 BV 号" aria-label="搜索或网址" required value="'+esc(lastParams?.q??lastParams?.url??lastParams?.bvid??'')+'"></form>'+
 '<div class="tools"><button type="button" id="watch" class="primary">▶ 展开播放</button><small class="muted">粘贴 BV 号或视频链接</small></div><div id="playing" class="tools" hidden></div><div id="results"></div>')
 const form=$('#lookup')
 void refreshBooks().catch(e=>toast(e.message))
 bind('#openDouyin',()=>go('douyin'))
 bind('#openWeb',()=>go(form.elements.value.value.trim()))
 bind('#watch',()=>{
   const selected=parseVideo(form.elements.value.value.trim())
   if(!selected)throw Error('请先粘贴 BV 号或完整的 B 站链接，也可以先搜索')
   return watch(selected.bvid,selected.page)
 })
 renderPlayer()
 if(lastParams)restoreSource(form,lastParams)
 form.onsubmit=e=>{
   e.preventDefault()
   const value=form.elements.value.value.trim()
   if(form.elements.kind.value==='visual')return void browse({kind:'page',mode:'visual',url:value})
   const selected=parseVideo(value)
   if(selected)return void browse({kind:'info',bvid:selected.bvid})
   const kind=/^https?:\/\//i.test(value)?'page':/^BV[0-9A-Za-z]{10}$/.test(value)?'info':
     form.elements.kind.value==='info'?'bili':form.elements.kind.value
   form.elements.kind.value=kind
   void browse({kind,...(kind==='page'?{url:value}:kind==='info'?{bvid:value}:{q:value})})
 }
 if(lastRead)renderReading(lastRead)
 else $('#results').innerHTML=''
}
function restoreSource(form,{kind,mode}){
 const select=form.elements.kind
 const source=kind==='page'&&mode==='visual'?'visual':kind
 select.value=Array.from(select.options).some(o=>o.value===source)?source:'bili'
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
 if(!desktop)return openTab('cinema',true,{bvid,page})
 await tool('act',{op:'play',bvid,page})
 watching=true;renderPlayer();toast('已在手机内播放')
}
function renderPlayer(){
 const box=$('#playing')
 if(!box)return
 box.hidden=!watching
 if(!watching){box.replaceChildren();return}
 box.innerHTML='<span class="tag">● '+modes[mode]+'</span><button id="watchSolo">她在看</button><button id="quietFilm">安静挂播</button><button id="autoWatch" aria-pressed="'+together+'">一起看</button><button id="takePhoto">抓拍</button><button id="closeVideo">关闭播放</button><button id="peek">看一眼当前画面</button><small>单次发图给当前模型</small><div class="reading" id="seen"></div>'
 bind('#takePhoto',()=>api('capture'))
 bind('#peek',async()=>{
   const data=await tool('read',{kind:'watch'})
   if($('#seen'))$('#seen').textContent=data.currentTime.toFixed(1)+' 秒 · '+data.description
 })
 for(const [id,next] of Object.entries({autoWatch:'together',watchSolo:'solo',quietFilm:'quiet'}))
   bind('#'+id,async()=>{const d=await api('cinema',{op:'toggle',mode:next});mode=d.mode;together=mode==='together';renderPlayer()})
 bind('#closeVideo',async()=>{await tool('act',{op:'close'});watching=false;renderPlayer()})
}
async function browse(params){
 const seq=++request
 lastParams=params;lastRead=null
 const fields=$('#lookup').elements
 fields.value.value=params.q??params.url??params.bvid??''
 restoreSource($('#lookup'),params)
 $('#results').innerHTML='<div class="card">正在读取公开资料…</div>'
 if($('#saveBook'))$('#saveBook').disabled=true
 $('#go').disabled=true
 try{
   const data=await tool('read',params)
   if(seq!==request||!active())return
   lastRead=data;renderReading(data);await refreshBooks()
 }catch(err){
   if($('#results')&&seq===request){
     $('#results').innerHTML='<div class="card">'+esc(err.message)+'</div>'+(params.kind==='bili'&&desktop?'<button id="guestWeb">打开 B 站网页</button><button id="guestReels">去刷精选</button>':'')
     bind('#guestWeb',()=>go('bili'));bind('#guestReels',()=>openTab('cinema',true,{room:'reels'}))
   }
 }
 finally{if($('#go')&&seq===request)$('#go').disabled=false}
}
function renderReading(data){
 const {kind,title,text,items,bvid,links}=data
 const card=(n,i)=>'<button class="entry" id="r'+i+'"><strong>'+esc(n.title)+'</strong><small>'+esc(n.bvid?n.author+' · '+n.duration:'P'+n.page+' · 查看字幕')+'</small></button>'+((n.bvid||bvid)&&kind!=='comments'?'<button class="playItem" id="play'+i+'">▶ 播放'+(n.page?' P'+esc(n.page):'')+'</button>':'')
 const paging=data.pages?'<div class="tools"><button id="prevDoc" '+(data.page<=1?'disabled':'')+'>上一页</button><b>'+data.page+' / '+data.pages+'</b><button id="nextDoc" '+(data.page>=data.pages?'disabled':'')+'>下一页</button></div>':''
 $('#results').innerHTML='<h3 class="listTitle">'+esc(title)+'</h3>'+paging+
 (data.image?'<button id="enlarge" class="previewImage" aria-label="放大图片"><img alt="正在读取图片"></button>':'')+
 (bvid?'<div class="tools"><button class="primary" id="playNow">▶ 播放</button><button id="info">简介 / 分 P</button><button id="cc">字幕</button><button id="hot">热评</button></div>':'')+
 (text?'<div class="reading card">'+esc(text)+'</div>':'')+items.map(card).join('')+
 links.map((l,i)=>'<button class="entry" id="ln'+i+'">'+esc(l.id)+' · '+esc(new URL(l.url).hostname)+'</button>').join('')+
 (data.next?'<button id="nextText">继续阅读</button>':'')+(kind==='bili'&&data.nextPage?'<button id="moreVideo">下一页</button>':'')+
 (kind==='comments'&&data.more?'<button id="moreComments">下一批评论</button>':'')+
 (!items.length&&!text&&!data.image?'<div class="card">未找到内容</div>':'')
 if(data.image){
   const img=$('#enlarge img')
   api('picture',{pageRef:data.pageRef}).then(url=>{
     if(img.isConnected&&/^data:image\/(png|jpeg|gif|webp);base64,/.test(url)){
       img.onload=()=>img.isConnected&&$('#results').scrollIntoView?.({block:'start'})
       img.src=url;img.alt=title
     }
   }).catch(e=>{img.alt=e.message})
   bind('#enlarge',()=>img.parentElement.classList.toggle('zoomed'))
 }
 const turn=delta=>browse({kind:'page',pageRef:data.pageRef,page:data.page+delta,mode:data.format==='visual'?'visual':data.image?'auto':'text'})
 bind('#nextDoc',()=>turn(1));bind('#prevDoc',()=>turn(-1))
 bind('#moreComments',()=>browse({kind:'comments',bvid,sort:lastParams?.sort,rpid:lastParams?.rpid,cursor:data.more}))
 bind('#playNow',()=>watch(bvid,data.page||1))
 items.forEach((n,i)=>bind('#play'+i,()=>watch(n.bvid||bvid,n.page||1)))
 bind('#info',()=>browse({kind:'info',bvid}))
 bind('#cc',()=>browse({kind:'subtitles',bvid}))
 bind('#hot',()=>browse({kind:'comments',bvid}))
 bind('#nextText',()=>{
   const {cursor,...target}=lastParams??{kind}
   if(!data.nextCursor)return browse({...target,offset:data.next})
   if(kind==='page')return browse({kind,pageRef:data.pageRef,cursor:data.nextCursor})
   const {offset,page,...source}=target
   return browse({...source,cursor:data.nextCursor})
 })
 bind('#moreVideo',()=>browse({kind:'bili',q:lastParams?.q,page:data.nextPage}))
 links.forEach((l,i)=>bind('#ln'+i,()=>browse({kind:'page',pageRef:data.pageRef,linkId:l.id})))
 items.forEach((n,i)=>bind('#r'+i,()=>browse(n.bvid?{kind:'info',bvid:n.bvid}:{kind:'subtitles',bvid,cid:n.cid})))
 view.scrollTop=0
 if(data.image)$('#results').scrollIntoView?.({block:'start'})
}
async function follow(e){
 const action=e.action
 if(e.params){lastParams=e.params;lastRead=e.page??null}
 if(action==='play'&&e.bvid){lastParams={kind:'info',bvid:e.bvid};lastRead=null}
 if(!active()||e.params||action==='play')await openTab('browser',false)
 if(!active()||e.sequence!==latest())return
 if(action==='web'&&!lastRead)$('#results')?.replaceChildren()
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
}
function event(e){
  if(e.type==='bookmarks'||e.type==='video')void refreshBooks().catch(e=>toast(e.message))
  if(e.type==='cowatch'){mode=e.mode||(e.enabled?'together':'quiet');together=mode==='together';renderPlayer()}
  if(e.type==='video'){watching=e.open;renderPlayer()}
}
return {open:browserPage,follow,event,get watching(){return watching}}
}
