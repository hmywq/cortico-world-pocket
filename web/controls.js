import {modePicker,watchSelection} from './watch.js'
export const time=seconds=>{
 const n=Math.floor(seconds||0)
 return (n>=3600?Math.floor(n/3600)+':':'')+String(Math.floor(n/60)%60).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
}
export function webFrame(url,title){
 const frame=document.createElement('iframe')
 frame.className='webFrame';frame.title=title
 const host=new URL(url).hostname
 if(new URL(url).origin===location.origin)throw Error('只允许独立站点')
 frame.setAttribute('sandbox',host==='player.bilibili.com'?'allow-scripts allow-same-origin':'allow-scripts allow-forms')
 frame.setAttribute('credentialless','')
 frame.allow='autoplay';frame.referrerPolicy='no-referrer'
 if(!('credentialless' in frame))throw Error('请在支持隔离网页的浏览器或 Windows 手机内打开')
 frame.src=url
 return frame
}
async function source(v,state,fail){
 if(!/\.m3u8(?:[?#]|$)/i.test(state.film.url||'')||v.canPlayType('application/vnd.apple.mpegurl')){
   v.src=state.src;return
 }
 const {default:Hls}=await import('hls.js')
 if(!Hls.isSupported())throw Error('此设备未启用 HLS 解码')
 if(!v.isConnected)return
 const hls=new Hls({enableWorker:false,maxBufferLength:30})
 hls.on(Hls.Events.ERROR,(_,event)=>{if(event.fatal)fail()})
 hls.loadSource(state.src);hls.attachMedia(v)
 return hls
}
export function captureFrame(v,e,call){
 if(!v||document.hidden||!v.isConnected||v.readyState<2||e.auto&&(v.paused||v.seeking))return
 const {key,ticket}=e
 try{
   const canvas=document.createElement('canvas')
   const scale=Math.min(1,(e.auto?560:960)/v.videoWidth,720/v.videoHeight)
   canvas.width=v.videoWidth*scale;canvas.height=v.videoHeight*scale
   canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height)
   let jpeg=''
   for(const q of [.85,.67,.44]){
     jpeg=canvas.toDataURL('image/jpeg',q).split(',')[1]
     if(jpeg.length<(e.auto?159990:349500))break
   }
   void call('frame',{ticket,key,jpeg,seconds:v.currentTime}).catch(()=>{})
 }catch{void call('frame',{ticket,key}).catch(()=>{})}
}
export function guardedSound(video,quiet,draw,initialMuted=false){
 const update=()=>{
   if(quiet?.()&&!video.muted)video.muted=true
   draw()
 }
 video.onvolumechange=update
 video.muted=initialMuted||!!quiet?.()
 update()
 return update
}
export function controls(ui,shape,state,back,swap,entry,native,initialMuted=false){
 const {$,icon,bind,api,esc,scene,drawIcons,toast,screen}=ui
 const {film,key}=state
 const direct=['local','direct'].includes(film.type)
 const btn=(id,ic,name)=>'<button id="'+id+'" title="'+name+'" aria-label="'+name+'">'+icon(ic)+'</button>'
 const call=(op,a={})=>api('cinema',{op,...a})
 scene('正在放映','<section class="cinema screening"><div class="projection">'+
   (direct?'<video crossorigin="anonymous" playsinline preload="metadata" disablepictureinpicture></video><div class="playbar">'+btn('playPause','play','播放或暂停')+
    '<time id="elapsedFilm">00:00</time><input id="seek" aria-label="进度" type="range" value="0" min="0" max="100" step=".1"><time id="durationFilm">00:00</time>'+
    '<select id="speed" aria-label="播放速度">'+[.5,.75,1,1.25,1.5,2].map(n=>'<option '+(n===1?'selected':'')+' value="'+n+'">'+n+'×</option>').join('')+'</select>'+
    btn('soundFilm','volume-2','静音')+'<input type="range" id="level" aria-label="音量" min="0" max="1" value=".6" step=".01"></div>':'')+
   '</div><div class="cinemaTools">'+btn('returnCinema','chevron-left','返回放映室')+btn('filmHome','house','返回主屏幕')+'<b>'+esc(film.title)+'</b>'+
   (state.cinemaSession?'<small id="duoStatus">'+esc(state.cinemaSession.partner||'单人放映')+'</small><button id="exitDuo">退出合屏</button>':film.bvid?'<button id="swap">'+(state.mode==='clean'?'原站':'纯净')+'</button>':'')+
   (direct||native&&!/^(?:https:\/\/)(?:[a-z0-9.-]+\.)?douyin\.com\.?\//i.test(state.src)?btn('stillFilm','camera','抓拍剧照')+modePicker(state.watch):'')+'</div>'+
   '<form id="diary"><input maxlength="180" required aria-label="观影手记" placeholder="记下这一刻…" value="'+esc(entry?.note)+'"><button>写手记</button></form>'+
   '<small id="playTip" role="status"></small></section>')
 const box=$('.projection'),v=$('.projection video')
 let hls,idle,closed=false,last=-Infinity,sound
 const tip=$('#playTip')
 const fail=()=>{tip.textContent='播放未成功，请核对片源和编码，或换用 MP4 / WebM。'}
 bind('#returnCinema',back)
 bind('#filmHome',()=>ui.openTab('home'))
 bind('#swap',swap)
 bind('#exitDuo',async()=>{await call('room',{action:'control',command:'solo'});shape.change('landscape')})
 bind('#stillFilm',()=>api('capture'))
 watchSelection($,call,toast)
 $('#diary').onsubmit=async e=>{
   e.preventDefault()
   try{await call('note',{text:e.target.querySelector('input').value});toast('手记已存入放映室')}
   catch{toast('手记未保存，请核对当前影片')}
 }
 function pulse(force=false){
   if(!v||closed||!v.videoWidth||v.readyState<2||!v.isConnected)return
   const seconds=v.currentTime,duration=Number.isFinite(v.duration)?v.duration:0
   $('#elapsedFilm').textContent=time(seconds);$('#durationFilm').textContent=time(duration)
   $('#seek').max=duration;$('#seek').value=seconds
   if(!force&&performance.now()-last<900)return
   last=performance.now()
   const media={seconds,duration,frames:v.getVideoPlaybackQuality().totalVideoFrames,
     paused:v.paused,ended:v.ended,bvid:'',title:'',page:1,browser:0,wide:shape.shape()!=='portrait'}
   void call('progress',{key,media}).catch(()=>{})
 }
 if(v){
   const reveal=()=>{
     clearTimeout(idle);box.classList.remove('playingIdle')
     if(!closed&&!v.paused)idle=setTimeout(()=>box.classList.add('playingIdle'),2600)
   }
   box.onpointermove=box.onpointerdown=box.onkeydown=reveal
   v.volume=.6
   v.onloadedmetadata=()=>{
     if(state.seconds>0&&state.seconds<v.duration-1)v.currentTime=state.seconds
     void v.play().catch(()=>{tip.textContent='轻点播放继续'})
   }
   v.onloadeddata=()=>pulse(true)
   v.ontimeupdate=()=>pulse()
   v.onplay=v.onpause=v.onseeked=v.onended=()=>{
     if(closed||!v.isConnected)return
     reveal()
     $('#playPause').innerHTML=icon(v.paused?'play':'pause');drawIcons()
     if(!v.paused)tip.textContent=''
     pulse(true)
   }
   v.onerror=fail
   const toggle=()=>v.paused?v.play():v.pause()
   bind('#playPause',toggle)
   v.onclick=()=>Promise.resolve(toggle()).catch(fail)
   $('#seek').oninput=e=>{v.currentTime=Number(e.target.value)}
   $('#speed').onchange=e=>{v.playbackRate=Number(e.target.value)}
   const audio=$('#soundFilm'),level=$('#level')
   sound=guardedSound(v,ui.quiet,()=>{
     const muted=v.muted||!v.volume,blocked=!!ui.quiet?.()
     audio.disabled=level.disabled=blocked
     const label=blocked?'后台静音':muted?'开声':'静音'
     audio.title=label;audio.setAttribute('aria-label',label)
     audio.innerHTML=icon(muted?'volume-x':'volume-2');drawIcons()
   },initialMuted)
   level.oninput=e=>{
     if(ui.quiet?.())return
     v.volume=Number(e.target.value);v.muted=false
   }
   bind(audio,()=>{if(!ui.quiet?.())v.muted=!v.muted})
   void source(v,state,fail).then(engine=>{if(closed)engine?.destroy();else hls=engine}).catch(fail)
 }else if(!native){
   try{box.append(webFrame(state.src,film.title))}catch(e){tip.textContent=e.message}
   if(!tip.textContent)tip.textContent='网页由站方提供。若禁止嵌入，请在 Windows 手机内打开。'
 }else tip.textContent='在手机上方的网页视口中观看，退出后可在手记页补记。'
 return {
   key,
   quiet:()=>sound?.(),
   frame(e){
     if(!closed&&e.key===key)captureFrame(v,e,call)
   },
   close(){
     if(closed)return
     pulse(true);closed=true;clearTimeout(idle);hls?.destroy()
     if(v){v.pause();v.removeAttribute('src');v.load()}
     box.querySelector('iframe')?.remove()
   }
 }
}
