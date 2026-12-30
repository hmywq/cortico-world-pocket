import {controls,time,webFrame} from './controls.js'
import {reelMenu,reelPlayer} from './reels.js'
import {dateRoom} from './dates.js'

export function cinemaView(ui,shape){
 const {$,api,view,esc,icon,bind,drawIcons,toast,scene,current,screen,desktop,apps}=ui
 const call=(op,params={})=>api('cinema',{op,...params})
 let player,section='home',pending=false,mode='clean',group='',request=0
 const playback=view.ownerDocument.createElement('div')
 playback.className='cinemaPlayback'
 playback.hidden=true
 view.after(playback)
 function hide(){playback.hidden=true;view.hidden=false}
 function reveal(){
   playback.hidden=false;view.hidden=true
   const heading=$('#title');if(heading)heading.textContent=playback.getAttribute('aria-label')||heading.textContent
 }
 const playerUI={...ui,$:selector=>playback.querySelector(selector),bind:(selector,fn)=>bind(selector,fn,playback),
   scene(label,html){
     const heading=$('#title');if(heading)heading.textContent=label
     playback.setAttribute('aria-label',label)
     playback.innerHTML=html;playback.scrollTop=0;drawIcons()
   }}
 const inside=()=>screen.dataset.app==='cinema'
 const sections={home:'放映室',reels:'刷刷',duo:'约片',local:'片库',books:'书签',notes:'手记'}
 function release(tell=true){
   if(!player)return
   const {key}=player
   player.close();player=undefined
   playback.replaceChildren();hide()
   if(tell)return call('stop',{key}).catch(()=>{})
 }
 function show(state,entry,manual=false){
   if(!inside())return
   if(player?.key===state.key)return reveal()
   release(false)
   reveal()
   mode=state.mode
   const back=async()=>{await release();if(inside())return render()}
   if(state.reel){
     section='reels'
     player=reelPlayer(playerUI,shape,state,back)
     return
   }
   if(state.cinemaSession)section='duo'
   if(!desktop&&state.film.url&&new URL(state.film.url).hostname==='www.douyin.com')shape.change?.('portrait')
   player=controls(playerUI,shape,state,back,()=>play({id:state.film.id,mode:mode==='clean'?'site':'clean'}),entry,desktop,ui.mirror&&!manual)
 }
 async function play(params,manual=true){
   pending=true
   try{
     const state=await call('play',{mode,...params})
     if(inside()){
       const {native,history,watch}=await call('list')
       if(native&&!desktop)return render()
       show({...state,watch},history.find(e=>e.film.id===state.film.id),manual)
     }
   }finally{pending=false}
 }
 async function importFiles(items){
   const files=items.filter(f=>/\.(mp4|webm|mkv|og[gv]|m4v|mov)$/i.test(f.name))
   if(!files.length)return toast('请选取受支持的视频文件')
   let id
   for(const file of files){
     toast('正在导入 '+file.name,60000)
     const {url}=await call('import',{name:file.name,size:file.size})
     const r=await fetch(url,{method:'POST',body:file,credentials:'omit',referrerPolicy:'no-referrer'})
     if(!r.ok)throw Error('导入失败，请检查文件大小和格式')
     id=(await r.json()).id
   }
   toast('影片已加入本地片库',1100)
   if(!inside())return
   if(files.length===1)return play({id})
   section='local'
   return render()
 }
 for(const event of ['dragover','drop'])screen.addEventListener(event,e=>{
   if(!inside())return
   e.preventDefault()
   if(event==='drop')void importFiles(Array.from(e.dataTransfer?.files??[])).catch(err=>toast(err.message))
 })
 function card(film,i,entry,attr='film'){
   const data=entry?.duration>0?Math.round(entry.seconds/entry.duration*100):0
   const detail=({local:'本地影片',direct:'公开直链',site:'网页',bili:'哔哩哔哩'})[film.type]
   return '<button class="poster" data-'+attr+'="'+i+'"><span class="cover art'+i%4+'">'+icon('play')+
     '<em>'+esc(entry?.seconds?time(entry.seconds):detail)+'</em>'+(data?'<progress max="100" value="'+data+'"></progress>':'')+'</span><strong>'+esc(film.title)+'</strong></button>'
 }
 async function render(refresh=false){
   const n=++request
   const {films,books,history,folders,now,native,interest,watch}=await call('list',{refresh})
   if(!inside()||n!==request)return
   if(native&&!desktop&&now){
     scene('小电视','<div class="cinema"><strong>正在 Windows 手机里放映</strong><p>'+esc(now.film.title)+'</p></div>');return
   }
   if(now)return show({...now,watch},history.find(e=>e.film.id===now.film.id))
   if(player)release(false)
   const last=history[0],local=section==='local'
   const data=local?films:history.slice(0,6).map(e=>e.film)
   const nav='<div class="theatreTabs">'+Object.entries(sections).map(([id,name])=>'<button data-room="'+id+'" aria-pressed="'+(id===section)+'">'+name+'</button>').join('')+'</div>'
   const files='<input id="movieFile" type="file" accept=".mp4,.m4v,.webm,.mkv,.ogg,.ogv,.mov" hidden multiple>'+
     '<input id="movieFolder" type="file" hidden webkitdirectory multiple>'
   const tools='<div class="importBar"><button id="importFilm">'+icon('upload')+' 导入影片</button><button id="mountFilm">'+icon('folder-open')+(desktop?' 挂载目录':' 导入文件夹')+'</button></div>'
   const feature='<button id="quickReel" class="primary">'+icon('smartphone')+' 竖屏开刷 · '+esc(interest||'B 站精选')+'</button><div class="marquee"><div class="beam"></div><small>'+icon('clapperboard')+' POCKET CINEMA</small>'+
     '<h3>'+esc(last?.film.title||'今晚看点什么？')+'</h3><button id="resume">'+icon(last?'play':'plus')+(last?last.seconds?'继续 · '+time(last.seconds):'再次播放':'选一部影片')+'</button></div>'
   const sources='<form id="movieSearch"><input maxlength="2048" required aria-label="片名、BV 号或公开直链" placeholder="搜 B 站 · BV 号 · MP4 / HLS"><button aria-label="搜索或播放">'+icon('search')+'</button></form>'+
    '<div class="pairs"><button data-mode="clean">纯净播放</button><button data-mode="site">原站播放</button><button id="douyin">抖音 · 零脚本</button></div><div id="movieResults"></div>'
   const list='<div class="row"><b>'+(local?'影片 · '+films.length:'最近观看')+'</b>'+(local?'<button id="reloadFilms">重新扫描</button>':'<button id="allFilms">片库 · '+films.length+' ›</button>')+'</div>'+
    '<div class="posters">'+data.map((f,i)=>card(f,i,history.find(e=>e.film.id===f.id))).join('')+'</div>'+
    (!data.length?'<div class="dropFilm">'+icon('film')+' '+(local?'片库还没有影片':'还没有观看记录')+'<button id="emptyFilm">导入影片</button>'+
      (local?'<button id="emptyReel">刷 B 站精选</button>':'')+'</div>':'')
   const shelf=folders.map((f,i)=>'<div class="row"><span>'+esc(f.name)+'</span><button data-unmount="'+i+'">移除挂载</button></div>').join('')
   const notes=history.map((h,i)=>'<article class="memo"><small>'+time(h.seconds)+' · '+new Date(h.updated).toLocaleDateString()+'</small><b>'+esc(h.film.title)+'</b><p>'+esc(h.note||'还没有手记')+'</p><button data-replay="'+i+'">继续观看</button><button data-write="'+i+'">写手记</button></article>').join('')||'<p>放映时写下的手记会出现在这里。</p>'
   const extra=['reels','duo'].includes(section)
   const content=extra?'<div id="cinemaExtra"></div>':section==='home'?'<div class="hall">'+feature+'<div>'+sources+tools+'</div></div>'+list:
     local?tools+shelf+list:section==='notes'?notes:'<div id="bookLibrary"></div>'
   scene('小电视','<section class="cinema">'+nav+files+content+'</section>')
   for(const b of view.querySelectorAll('[data-room]'))bind(b,()=>{section=b.dataset.room;return render()})
   const startReel=async e=>{
     const b=e.currentTarget;b.disabled=true;b.textContent='正在打开竖屏…'
     try{await call('reels',{input:interest&&b.id!=='emptyReel'?{source:'bili',q:interest+' 竖屏'}:{source:'featured'}});if(inside())await render()}
     catch{if(inside()){section='reels';await render();toast('请换频道或打开本地视频')}}
   }
   bind('#quickReel',startReel);bind('#emptyReel',startReel)
   if(section==='reels')reelMenu(ui,call,{folders,films,tools,interest},()=>render(),()=>{section='local';return render()})
   if(section==='duo')await dateRoom(ui,call,{books,history},()=>render())
   bind('#allFilms',()=>{section='local';return render()})
   bind('#reloadFilms',()=>render(true))
   bind('#importFilm',()=>$('#movieFile').click())
   bind('#emptyFilm',()=>$('#movieFile').click())
   bind('#mountFilm',()=>{
     if(desktop)return window.chrome.webview.postMessage({type:'pick-movies'})
     $('#movieFolder').click()
   })
   for(const input of view.querySelectorAll('[type=file]'))input.onchange=async()=>{
     const items=[...input.files]
     input.value=''
     try{await importFiles(items)}catch(e){toast(e.message)}
   }
   folders.forEach((f,i)=>bind('[data-unmount="'+i+'"]',async()=>{await call('unmount',{id:f.id});await render()}))
   data.forEach((f,i)=>bind('[data-film="'+i+'"]',()=>play({id:f.id})))
   history.forEach((h,i)=>{
     bind('[data-replay="'+i+'"]',()=>play({id:h.film.id}))
     bind('[data-write="'+i+'"]',()=>{
       const row=$('[data-write="'+i+'"]').parentElement
       const input=document.createElement('input');input.value=h.note||'';input.maxLength=180
       input.setAttribute('aria-label','一句话手记')
       const save=document.createElement('button');save.textContent='保存手记'
       row.replaceChildren(input,save);input.focus()
       bind(save,async()=>{await call('note',{id:h.film.id,text:input.value});await render()})
     })
   })
   bind('#resume',()=>last?play({id:last.film.id}):$('#movieSearch input').focus())
   bind('#douyin',()=>play({url:'https://www.douyin.com/',title:'抖音',mode:'site'}))
   function mark(){for(const b of view.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode))}
   for(const b of view.querySelectorAll('[data-mode]'))bind(b,()=>{mode=b.dataset.mode;mark()})
   mark()
   if($('#movieSearch'))$('#movieSearch').onsubmit=async e=>{
     e.preventDefault()
     const q=e.target.querySelector('input').value.trim(),box=$('#movieResults')
     try{
       if(/^BV[a-zA-Z0-9]{10}$/.test(q))return await play({bvid:q})
       if(/^https?:\/\//i.test(q))return await play({url:q})
       box.textContent='正在搜索 B 站…'
       const hits=await call('search',{q})
       if(!box.isConnected)return
       box.innerHTML=hits.map((a,i)=>'<button data-hit="'+i+'">'+icon('play')+esc(a.title)+'</button>').join('')||'未找到公开视频'
       hits.forEach((a,i)=>bind('[data-hit="'+i+'"]',()=>play(a)));drawIcons()
     }catch{
       box.innerHTML='<p>访客搜索或片源暂不可用</p><button id="switchReel">看精选短片</button><button id="switchSite">到 B 站查找</button>'
       bind('#switchReel',()=>$('#quickReel').click())
       bind('#switchSite',()=>ui.tool('read',{kind:'go',url:'bili'}))
     }
   }
   if(section==='books')library(books)
 }
 function library(books,edit){
   const groups=['',...new Set(books.map(b=>b.group))]
   if(!groups.includes(group))group=''
   $('#bookLibrary').innerHTML='<div class="row"><b>影音书签</b><button id="packFilm">导入 JSON 片单</button><input type="file" accept=".json,application/json" id="packFile" hidden></div><form id="movieBook"><div class="row"><input required maxlength="60" placeholder="书签名" name="title"><input required maxlength="18" name="group" placeholder="分类"></div>'+
     '<input required maxlength="2048" type="url" name="url" placeholder="公开网页或影片直链"><button>'+(edit?'保存修改':'添加书签')+'</button></form>'+
     '<div class="tools">'+groups.map((g,i)=>'<button data-group="'+i+'" aria-pressed="'+(group===g)+'">'+esc(g||'全部')+'</button>').join('')+'</div>'+
     books.map((b,i)=>group&&group!==b.group?'':'<article class="memo"><small>'+esc(b.group)+'</small><b>'+esc(b.title)+'</b><button data-show="'+i+'">观看</button><button data-change="'+i+'">编辑</button><button data-drop="'+i+'">删除</button></article>').join('')
   bind('#packFilm',()=>$('#packFile').click())
   $('#packFile').onchange=async e=>{
     const f=e.target.files[0]
     if(!f)return
     try{
       if(f.size>128000)throw Error()
       const {added}=await call('pack',{json:await f.text()})
       group='';await render();toast('已导入 '+added+' 部，重复网址已跳过')
     }catch{toast('请选含 1 至 20 条公开网址的 JSON 片单')}finally{e.target.value=''}
   }
   const form=$('#movieBook')
   for(const k of ['title','group','url'])form.elements[k].value=edit?.[k]||''
   form.onsubmit=async e=>{
     e.preventDefault()
     try{await call('bookmark',{item:{...Object.fromEntries(new FormData(form)),id:edit?.id}});group='';await render()}
     catch{toast('请核对书签名称、分类与公开网址')}
   }
   groups.forEach((g,i)=>bind('[data-group="'+i+'"]',()=>{group=g;library(books)}))
   books.forEach((b,i)=>{
     bind('[data-show="'+i+'"]',()=>play({url:b.url,title:b.title}))
     bind('[data-change="'+i+'"]',()=>{library(books,b);view.scrollTop=0})
     bind('[data-drop="'+i+'"]',async()=>{await call('remove',{id:b.id});await render()})
   })
 }
 return {
   release,hide,visible:()=>!playback.hidden,quiet:on=>player?.quiet(on),
   playing:key=>pending||player?.key===key&&!playback.hidden,
   async open(k,params){
     if(params?.room)section=params.room
     if(params?.bvid)return play(params,false)
     if(player&&!params?.room)return reveal()
     await render()
   },
   async webApp(id){
     const name=apps().find(a=>a.id===id)?.name
     try{
       const data=await api('catalog',{op:'launch',id})
       if(screen.dataset.app!==id)return
       scene(name,'')
       if(data.native)scene(name,'<button id="reopen">重新打开</button>')
       else view.append(webFrame(data.url,name))
       bind('#reopen',()=>ui.openTab(id))
     }catch{scene(name,'<p>当前网页未能加载，请检查地址和站点的嵌入权限。</p>')}
   },
   event(e){
     if(e.type==='movies'&&inside()){
       if(e.error)return toast('文件夹未挂载，请核对目录权限')
       if(!player){section='local';void render().catch(err=>toast(err.message))}
     }
     if(e.type==='cinema-control'&&player?.key===e.key){
       const v=playback.querySelector('video')
       if(e.op==='pause')v?.pause()
       else if(v)void v.play().catch(()=>toast('轻点继续播放'))
     }
     if(e.type==='cinema-notice')toast(e.message,5000)
     if(e.type==='qq-update'&&e.masked&&$('#cinemaExtra'))for(const b of view.querySelectorAll('[data-invite]')){
       b.dataset.confirm='no';b.textContent='QQ 约主人'
       $('[data-reply="'+b.dataset.invite+'"]').textContent=''
     }
     if(e.type==='cinema-room'&&inside()&&section==='duo'&&!player&&!$('#cinemaExtra input:focus'))void render().catch(()=>{})
     if(e.type==='cinema-frame'&&(!e.native||desktop))player?.frame(e)
     if(e.type==='cinema-stop'&&player?.key===e.key){
       release(false)
       if(inside()&&!pending)void render().catch(err=>toast(err.message))
     }
     if(e.type==='cowatch')for(const select of [$('#togetherFilm'),playback.querySelector('#togetherFilm')])if(select)select.value=e.mode
   }
 }
}
