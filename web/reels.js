import {modePicker,watchSelection} from './watch.js'
import {captureFrame,time,webFrame,guardedSound} from './controls.js'

export function reelMenu(ui,call,{folders,films,tools,interest},refresh,library){
 const {$,bind,esc,toast,icon,drawIcons}=ui
 const categories=[...new Set([interest,'萌宠','搞笑','二次元','风景'].filter(Boolean))]
 $('#cinemaExtra').innerHTML='<section class="reelMenu"><header><small>POCKET REELS</small><h2>口袋刷刷</h2><span>向上划看下一条 · 静音开场</span>'+icon('smartphone')+'</header>'+
  '<button id="featured" class="primary">直接刷 B 站精选</button><form id="reelSearch"><b>B 站 · 三分钟以内</b><div class="row"><input required maxlength="48" aria-label="短片关键词" placeholder="搜点喜欢的…"><button>开刷</button></div>'+
  '<div class="pairs">'+categories.map(q=>'<button type="button" data-reel="'+esc(q)+'">'+esc(q)+'</button>').join('')+'</div></form>'+
  '<section><b>本地 · '+films.length+' 条</b><div class="row"><select id="reelFolder" aria-label="刷片目录"><option value="">全部片库</option>'+
   folders.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>').join('')+'</select><button id="localReel">'+icon('play')+' 本地开刷</button></div>'+tools+'</section>'+
  '<p role="status" id="reelMessage">支持滚轮、上下键和拖动</p></section>'
 drawIcons()
 let busy=false
 async function start(input){
   if(busy)return
   busy=true
   const msg=$('#reelMessage')
   msg.textContent=input.source==='local'?'整理本地片库…':'正在找公开短片…'
   try{
     const result=await call('reels',{input})
     if(result?.empty)msg.textContent=input.source==='local'?'这个目录没有影片，请导入或挂载。':'没找到三分钟内的短片，换个关键词试试。'
     else if(result?.key&&msg.isConnected)await refresh()
   }catch{msg.textContent='片源暂时无法打开，可改看本地片库。'}
   finally{busy=false}
 }
 bind('#featured',()=>start({source:'featured'}))
 for(const q of categories)bind('[data-reel="'+q+'"]',()=>start({source:'bili',q:q+' 竖屏'}))
 $('#reelSearch').onsubmit=e=>{e.preventDefault();void start({source:'bili',q:$('#reelSearch input').value})}
 bind('#localReel',()=>{
   if(!films.length){toast('请先导入或只读挂载影片');return library()}
   return start({source:'local',folder:$('#reelFolder').value||undefined})
 })
}

const wheels=new WeakMap()
export function swipe(box,move,tap){
 let start
 const keys=e=>{
   if(!box.isConnected||box.closest('[hidden]')||e.repeat||e.altKey||e.ctrlKey||!['ArrowUp','ArrowDown'].includes(e.key))return
   e.preventDefault();move(e.key==='ArrowDown'?1:-1)
 }
 const doc=box.ownerDocument
 doc.addEventListener('keydown',keys)
 box.onwheel=e=>{
   e.preventDefault()
   const now=performance.now()
   if(Math.abs(e.deltaY)>2&&now-(wheels.get(doc)??-Infinity)>280)move(Math.sign(e.deltaY))
   wheels.set(doc,now)
 }
 box.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0||e.target.closest('button'))return
   start=e.clientY;box.setPointerCapture?.(e.pointerId)
 }
 box.onpointermove=e=>{
   if(start!=null&&e.isPrimary)box.style.setProperty('--slide',Math.max(-110,Math.min(110,e.clientY-start))+'px')
 }
 function reset(){start=undefined;box.style.removeProperty('--slide')}
 box.onpointercancel=reset
 box.onpointerup=e=>{
   if(start==null||!e.isPrimary)return
   const dy=start-e.clientY
   reset()
   if(Math.abs(dy)>42)move(Math.sign(dy))
   else if(Math.abs(dy)<8)tap()
 }
 return ()=>doc.removeEventListener('keydown',keys)
}

export function reelPlayer(ui,shape,state,back){
 const {$,icon,scene,api,bind,esc,toast,drawIcons,animate,desktop}=ui
 const {key,film,reel}=state
 const local=film.type==='local'
 const call=(op,a)=>api('cinema',{op,...a})
 const b=(id,ic,label)=>'<button id="'+id+'" aria-label="'+label+'">'+icon(ic)+'<small>'+label+'</small></button>'
 scene('口袋刷刷','<section class="cinema reelScreen"><div class="reelBox" aria-label="竖屏短视频">'+
   (local?'<video playsinline preload="auto" muted disablepictureinpicture></video>':'')+
   '<div class="reelTop">'+b('reelBack','chevron-left','返回')+b('reelHome','house','主屏幕')+'<strong>口袋刷刷</strong><small>'+(reel.index+1)+' / '+reel.total+'</small></div>'+
   '<aside>'+b('reelPrev','arrow-up','上一条')+b('reelNext','arrow-down','下一条')+
   (local?b('reelToggle','pause','暂停')+b('reelSound','volume-x','开声')+'<button id="reelSpeed" aria-label="切换倍速">1×</button>'+
    b('reelSnap','camera','抓拍')+modePicker(state.watch):'')+'</aside>'+
   '<footer><small>'+esc(reel.stroll?'空闲小憩 · 静音':reel.label)+'</small><strong>'+esc(film.title)+'</strong><span></span></footer>'+
   '<progress value="0" max="1"></progress></div></section>',0)
 const box=$('.reelBox'),v=$('.reelBox video'),progress=$('.reelBox progress'),tip=$('.reelBox footer span')
 let busy=false,closed=false,last=-Infinity,sound
 function move(dir){
   if(busy||closed)return
   busy=true
   void call('chrome',{key,action:dir>0?'next':'prev'}).catch(()=>toast('这条暂时没打开')).finally(()=>{busy=false})
 }
 bind('#reelBack',back);bind('#reelHome',()=>ui.openTab('home'));bind('#reelPrev',()=>move(-1));bind('#reelNext',()=>move(1))
 function toggle(){if(v)v.paused?void v.play().catch(()=>toast('轻点播放')):v.pause()}
 const stop=swipe(box,move,toggle)
 if(reel.direction)animate(box,[{transform:'translateY('+(reel.direction*18)+'%)',opacity:.6},{transform:'none',opacity:1}],170)
 if(v){
   v.volume=.35
   const audio=$('#reelSound')
   sound=guardedSound(v,ui.quiet,()=>{
     audio.disabled=!!ui.quiet?.()
     const label=audio.disabled?'后台静音':v.muted?'开声':'静音'
     audio.setAttribute('aria-label',label)
     audio.innerHTML=icon(v.muted?'volume-x':'volume-2')+'<small>'+label+'</small>';drawIcons()
   },true)
   const pulse=(force=false)=>{
     if(!v.isConnected||closed||v.readyState<2||!v.videoWidth)return
     const duration=Number.isFinite(v.duration)?v.duration:0,seconds=v.currentTime
     progress.max=duration||1;progress.value=seconds
     tip.textContent=time(seconds)+' / '+time(duration)+(v.paused?'   ·   已暂停':'')
     if(!force&&performance.now()-last<800)return
     last=performance.now()
     const media={seconds,duration,frames:v.getVideoPlaybackQuality().totalVideoFrames,paused:v.paused,ended:v.ended,
       bvid:'',title:'',page:1,browser:0,wide:false}
     void call('progress',{key,media}).catch(()=>{})
   }
   v.onloadeddata=v.onplaying=v.onpause=v.onended=()=>{
     if(closed||!box.isConnected)return
     $('#reelToggle').innerHTML=icon(v.paused?'play':'pause')+'<small>'+(v.paused?'播放':'暂停')+'</small>'
     $('#reelToggle').ariaLabel=v.paused?'播放':'暂停';drawIcons();pulse(true)
   }
   v.ontimeupdate=()=>pulse()
   v.onerror=()=>{tip.textContent='此片无法解码，向上划换一条'}
   bind('#reelToggle',toggle)
   bind('#reelSpeed',()=>{
     v.playbackRate=({1:1.25,1.25:1.5,1.5:2,2:1})[v.playbackRate]||1
     $('#reelSpeed').textContent=v.playbackRate+'×'
   })
   bind(audio,()=>{if(!ui.quiet?.())v.muted=!v.muted})
   bind('#reelSnap',async()=>{await api('capture');toast('剧照已保存')})
   watchSelection($,call,toast)
   v.src=state.src;void v.play().catch(()=>{tip.textContent='轻点播放继续'})
 }else if(!desktop){
   try{box.prepend(webFrame(state.src,film.title));tip.textContent='在 Windows 手机上可自动连播与抓拍'}
   catch(e){tip.textContent=e.message}
 }
 return {key,quiet:()=>sound?.(),frame:e=>{if(!closed&&e.key===key)captureFrame(v,e,call)},close(){
   closed=true;stop()
   if(v){v.pause();v.removeAttribute('src');v.load()}
   box.querySelector('iframe')?.remove()
 }}
}
