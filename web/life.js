import {songbook} from './songbook.js'
const walls={xingli:'星璃 · 傍晚咖啡馆',sushifish:'苏轼鱼 · 临水窗边',aurora:'液态极光',sunset:'柔光',dust:'暗夜星云',mist:'鲸海'}
const styles={xingli:'星海紫',sushifish:'深海鲸蓝'}
const night=()=>new Date().getHours()<6||new Date().getHours()>=19
const period=()=>['夜深了','早上好','上午好','下午好','傍晚好','晚上好'][[6,9,12,17,19,24].findIndex(h=>new Date().getHours()<h)]
const hhmm=ms=>new Date(ms).toTimeString().slice(0,5)
const duration=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
const wave='<span class="soundwave" aria-hidden="true">'+[3,7,11,5,10,6,3].map((h,i)=>'<i style="height:'+h+'px;animation-delay:-'+(i*.17)+'s"></i>').join('')+'</span>'
const star='<path d="M0 -5Q.6 -.7 4 0Q.6 .7 0 5Q-.6 .7 -4 0Q-.6 -.7 0 -5" fill="#fff"/>'
// Original panoramic illustration. The four palettes share layers so the light and dark modes stay independent.
const panorama='<svg aria-hidden="true" class="panorama" viewBox="0 0 360 134" preserveAspectRatio="xMidYMid slice"><defs>'+
 '<linearGradient id="haze" x2="0" y2="1"><stop stop-color="var(--zenith)"/><stop offset=".67" stop-color="var(--rim)"/><stop offset="1" stop-color="var(--far)"/></linearGradient>'+
 '<linearGradient id="surf" x2=".2" y2="1"><stop stop-color="var(--far)"/><stop offset="1" stop-color="var(--sea)"/></linearGradient>'+
 '<linearGradient id="sky-ray" x1=".4" x2=".55" y2="1"><stop stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="var(--ray)" stop-opacity=".86"/></linearGradient>'+
 '<radialGradient id="glow"><stop stop-color="#fff9d6"/><stop offset=".34" stop-color="#ffedcd" stop-opacity=".57"/><stop offset="1" stop-color="#ffefcb" stop-opacity="0"/></radialGradient>'+
 '</defs><rect width="360" height="134" fill="url(#haze)"/>'+
 '<path d="M53 -20H330Q255 12 229 37T93 73C209 48 190 7 53 -20" fill="url(#sky-ray)" opacity=".72"/>'+
 '<path d="M217 -10H374V10Q315 6 262 37T126 68Q251 48 217 -10" fill="url(#sky-ray)" opacity=".63"/>'+
 '<circle cx="270" cy="54" r="77" fill="url(#glow)"/><circle cx="270" cy="54" r="23" fill="#fff7d9"/>'+
 Array.from({length:48},(_,i)=>'<circle fill="white" cx="'+((i*83+32)%357)+'" cy="'+((i*i*19+11)%73)+'" r="'+(.35+i%5*.14)+'" opacity="'+(.4+i%4*.15)+'"/>').join('')+
 '<g transform="translate(175 27)">'+star+'</g><g transform="translate(319 18)scale(.72)">'+star+'</g><g transform="translate(226 56)scale(.5)">'+star+'</g>'+
 '<path d="M246 42l45 -3 30 4h-70m-77 18l20 -4 27 2 16 3m32 1 32 -4 37 5" fill="#fff7e7" opacity=".57"/>'+
 '<path d="M0 72L93 36 159 57 189 75 215 69 248 80 270 75 289 73 325 60 360 44V99H0Z" fill="var(--far)"/>'+
 '<path d="M0 54L80 49 134 75 164 71 188 78 235 86 268 83 306 79 344 66 360 68V94H0Z" fill="var(--sea)" opacity=".65"/>'+
 '<path d="M0 86H360V134H0Z" fill="url(#surf)"/><path d="M254 86h36l-9 2 15 2 -36 2 18 1 -32 1 26 2 14 2 -39 2 46 2 -34 2 24 2 -20 1 32 2 -55 2 25 1 -20 2 40 2 -22 1 45 2 -64 4 38 2 -8 9h24" fill="#ffedce" opacity=".63"/>'+
 '<path d="M0 53L120 81 136 83 177 93 203 95 176 97 126 98 91 106 57 107 0 122ZM360 70L331 82 319 83 300 89 282 92 328 93 310 96 360 99Z" fill="var(--deep)"/>'+
 '<path d="M0 134V98L50 94 129 114 151 114 219 134ZM360 134V101L349 107 330 110 303 120 274 134Z" fill="var(--deep)"/>'+
 '<path d="M192 110h29m-36 4h34m64 -15h19m-65 10h8m53 -5h29m-103 17h27m23 -30h7m-99 9h25" stroke="#fffbe9" opacity=".62" stroke-linecap="round"/>'+
 '<g transform="translate(231 99)"><path d="M-10 1H11L7 4H-5ZM0 -25V-1H-9Q-1 -15 0 -25" fill="var(--deep)"/><path d="M1 -20V-1H9Q4 -8 1 -20" fill="#fff7de"/><path d="M-6 6H8L1 7H-4L4 10H-2" opacity=".56" fill="var(--deep)"/></g></svg>'
function band(items){
 const hours=Array(24).fill(0)
 for(const row of items)hours[new Date(row.at).getHours()]++
 return '<div class="dayBars" aria-hidden="true">'+hours.map((n,h)=>'<i class="'+(n?'used ':'')+(h>=6&&h<18?'day':'')+'" style="--h:'+Math.min(100,22+n*17)+'%"></i>').join('')+'</div>'
}
export function fileData(file,mb=4){
 if(!file||file.size>mb*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('请选择 '+mb+' MiB 以内的 PNG、JPEG 或 WebP 图片')
 return new Promise((ok,fail)=>{
   const r=new FileReader()
   r.onerror=()=>fail(Error('图片读取失败'))
   r.onload=()=>ok(r.result)
   r.readAsDataURL(file)
 })
}
export function lifeView({$,api,screen,view,esc,icon,drawIcons,scene,bind,toast,openTab,current,animate,hasApp}){
 const make=tag=>view.ownerDocument.createElement(tag)
 let theme={mode:'light',wall:'xingli',style:'xingli'},badge,song={},foot=[],offset=0,albumOffset=0,albumKey,albumRequest=0
 const toggle=make('button')
 toggle.className='bare';toggle.id='light'
 $('#pin').before(toggle)
 const strip=make('div')
 strip.id='strip';strip.hidden=true
 $('nav').before(strip)
 const post=make('div')
 post.id='post';post.hidden=true
 screen.append(post)
 const dark=()=>theme.mode==='dark'
 const emblemIcon=()=>icon(theme.style==='sushifish'?'waves':'orbit')
 const emblem=()=>'<span class="phoneEmblem" aria-hidden="true">'+emblemIcon()+'</span>'
 let themeApplied=false,themeMotion
 function look(t){
   if(!t)return
   const next={style:'xingli',...t}
   if(themeApplied&&['style','mode','wall','image'].every(k=>next[k]===theme[k]))return
   if(themeApplied){
     themeMotion?.cancel()
     themeMotion=animate?.(screen,[{opacity:.76},{opacity:1}],190)
   }
   themeApplied=true;theme=next
   screen.dataset.mode=t.mode;screen.dataset.wall=t.wall;screen.dataset.style=theme.style
   screen.style.setProperty('--custom',t.wall==='custom'&&/^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(t.image)?'url("'+t.image+'")':'none')
   toggle.innerHTML=icon(dark()?'sun':'moon')
   toggle.title=dark()?'切换到浅色':'切换到深色'
   toggle.setAttribute('aria-label',toggle.title)
   for(const b of view.querySelectorAll('[data-wall]'))b.setAttribute('aria-pressed',String(b.dataset.wall===theme.wall))
   for(const b of view.querySelectorAll('button[data-style]'))b.setAttribute('aria-pressed',String(b.dataset.style===theme.style))
   for(const mark of screen.querySelectorAll('.phoneEmblem'))mark.innerHTML=emblemIcon()
   const face=screen.querySelector('.starFace')
   if(face)face.innerHTML=theme.style==='sushifish'?icon('waves'):'✦'
   drawIcons()
 }
 async function setTheme(t){look(await api('theme',t))}
 bind('#light',()=>setTheme({mode:dark()?'light':'dark'}))
 function choose(input,fn,limit){
   input.onchange=async()=>{
     if(!input.files?.length)return
     try{await fn(await fileData(input.files[0],limit))}catch(e){toast(e.message)}finally{input.value=''}
   }
 }
 const input='<input type="file" accept="image/png,image/jpeg,image/webp" hidden>'
 function wallpaper(){
   const area=$('#walls')
   area.innerHTML='<strong>界面风格</strong><div class="styleChoice" role="group" aria-label="界面风格">'+
    Object.entries(styles).map(([id,name])=>'<button type="button" data-style="'+id+'" aria-pressed="'+(id===theme.style)+'">'+icon(id==='sushifish'?'waves':'orbit')+name+'</button>').join('')+'</div>'+
    '<div class="row"><strong>桌面壁纸</strong><button id="localWall" type="button">'+icon('image')+' 本地图片</button>'+input+'</div>'+
    '<div class="swatches">'+Object.entries(walls).map(([id,name])=>'<button type="button" data-wall="'+id+'" aria-pressed="'+(id===theme.wall)+'" title="'+name+'" aria-label="'+name+'"><i></i>'+name.split(' · ')[0]+'</button>').join('')+'</div>'
   for(const b of area.querySelectorAll('button[data-style]'))bind(b,()=>setTheme({style:b.dataset.style}))
   for(const b of area.querySelectorAll('[data-wall]'))bind('[data-wall="'+b.dataset.wall+'"]',()=>setTheme({wall:b.dataset.wall,mode:['aurora','dust'].includes(b.dataset.wall)?'dark':'light'}),area)
   bind('#localWall',()=>area.querySelector('input').click())
   choose(area.querySelector('input'),async image=>{await setTheme({image});toast('已设为桌面壁纸')},6)
   drawIcons()
 }
 function clock(){
   const now=new Date()
   if($('#today'))$('#today').textContent=now.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'short'})
   if($('#mood'))$('#mood').textContent=(badge?.star?badge.label:playing()?'正在听歌':badge?.label)||period()
   screen.dataset.night=String(night())
   if(now.getHours()===0&&now.getMinutes()===0&&$('#today'))void refreshFoot()
 }
 function setBadge(value){
   badge=value
   clock()
   post.hidden=!value?.star
   if(post.hidden)return
   const text={group:'正在看群里的新消息',private:'正在翻看私信',moment:'正在翻看动态',bottle:'海面上飘来一只瓶子',wolf:'正在参与一局狼人杀',square:'正在逛星邮广场'}
   const glyph=value.kind==='clock'?'alarm-clock':value.kind==='bottle'?'waves':'mail'
   post.innerHTML='<button id="postHide" aria-label="收起提醒">'+icon('x')+'</button><span class="postIcon">'+icon(glyph)+'</span><div><b>'+esc(value.label)+'</b><small>'+esc(value.detail||text[value.kind]||'正在查看星邮')+'</small></div><i></i>'
   bind('#postHide',()=>api('badge-dismiss'));drawIcons()
   animate(post,[{transform:'translateY(-12px)',opacity:.2},{transform:'none',opacity:1}],185)
 }
 const book=songbook({$,api,esc,icon,bind,toast,drawIcons},control)
 const art=()=>'<span class="artwork">'+(song.cover?'<img alt="" src="'+esc(song.cover)+'">':'<i></i>')+'</span>'
 const playing=()=>song.status==='playing'
 const line=()=>song.status==='error'?(song.hint||'暂时无法播放，点按重试'):song.status==='loading'?'正在连接…':song.line||song.track?.author||'搜索歌曲'
 const button=(op,ic,label)=>'<button data-music="'+op+'" aria-label="'+label+'" title="'+label+'">'+icon(ic)+'</button>'
 const controls=()=>button(playing()?'pause':'resume',playing()?'pause':'play',playing()?'暂停':'播放')+button('next','skip-forward','下一首')
 const mini=()=>'<button data-open="music" class="songLink">'+art()+'<span><b>'+esc(song.track?.title||'听歌')+'</b><small>'+esc(line())+'</small></span></button><div class="deck">'+wave+(song.track?controls():button('pick','play','选一首'))+'</div>'
 const trail=()=>'<span>'+icon('footprints')+' 今日足迹</span><b>'+foot.length+'<em> 次</em></b>'+band(foot)+'<small>'+esc(foot[0]?.label||'新的一天')+'</small>'
 function home(has=()=>true){
   return '<button class="sky" data-open="about">'+panorama+'<span id="today"></span><strong data-name></strong><small><i></i><span id="mood"></span></small></button>'+
   '<div class="widgets">'+(has('music')?'<div id="mini" class="glass">'+mini()+'</div>':'')+(has('footprint')?'<button class="glass" id="trail" data-open="footprint">'+trail()+'</button>':'')+'</div>'
 }
 function bindHome(){clock();if($('#mini'))bindMusic($('#mini'));void refreshFoot()}
 async function refreshFoot(){
   if(!$('#trail')&&!$('#timeline'))return
   const target=$('#trail'),page=offset
   try{
     const data=await api('footprint',{offset:target?0:page})
     if(target?.isConnected){foot=data.items;target.innerHTML=trail();drawIcons()}
     else if($('#timeline')&&page===offset)renderDay(data)
   }catch{}
 }
 function renderDay(data){
   const {items,date}=data
   const body=$('#timeline')
   body.innerHTML='<div class="row dateNav"><button id="older" aria-label="上一天" '+(offset===29?'disabled':'')+'>'+icon('chevron-left')+'</button><b>'+(offset?date:'今天 · '+date.slice(5))+'</b><button id="newer" aria-label="下一天" '+(offset?'':'disabled')+'>'+icon('chevron-right')+'</button></div>'+
     '<div class="glass dayCard"><div class="row"><b>'+items.length+' 次足迹</b>'+icon('sun')+'</div>'+band(items)+'<div class="row"><small>00</small><small>06</small><small>12</small><small>18</small><small>24</small></div></div>'+
     (items.map(i=>'<div class="step"><time>'+hhmm(i.at)+'</time><span>'+icon(({focus:'moon',game:'gamepad-2',notes:'notebook-pen',memory:'library',qq:'message-circle',clock:'alarm-clock',album:'camera',collect:'image',music:'music-2',browser:'globe-2',video:'play',meal:'coffee',rest:'moon',daily:'sun'})[i.kind]||'mail')+'</span><div><b>'+esc(i.label)+'</b>'+(i.title?'<small>'+esc(i.title)+'</small>':'')+'</div></div>').join('')||'<p class="emptyStickers">这天还没有足迹</p>')
   bind('#older',()=>{offset++;return refreshFoot()});bind('#newer',()=>{offset--;return refreshFoot()});drawIcons()
 }
 async function footprint(){offset=0;scene('今日足迹','<div id="timeline"></div>');await refreshFoot()}
 function bindMusic(box){
   if(!box)return
   for(const b of box.querySelectorAll('[data-music]'))bind('[data-music="'+b.dataset.music+'"]',async()=>{
     const op=b.dataset.music
     if(op==='pick')return openTab('music')
     await control({op})
   },box)
   bind('.songLink',()=>openTab('music'),box)
 }
 let displayKey='',paintedCover
 function update(data){
   if(!data)return
   if(Object.hasOwn(data,'track')&&data.track?.bvid!==song.track?.bvid)song.cover=''
   song={...song,...data}
   screen.dataset.playing=String(playing())
   strip.hidden=!song.track||['home','music'].includes(screen.dataset.app)
   const key=JSON.stringify([song.track?.bvid,song.track?.title,song.track?.author,song.status,song.source,screen.dataset.app])
   const coverChanged=song.cover!==paintedCover
   if(key!==displayKey||coverChanged){
     displayKey=key;paintedCover=song.cover
     for(const box of [$('#mini'),strip.hidden?null:strip])if(box){box.innerHTML=mini();bindMusic(box)}
     const panel=$('#now')
     if(panel){
       panel.innerHTML='<div class="playingTitle">'+art()+'<div><b>'+esc(song.track?.title||'听歌')+'</b><small>'+esc(song.track?(song.source?song.source+' · ':'')+song.track.author:'网易云优先 · 也可以听本地音乐')+'</small></div></div>'+
         (song.track?'<div id="lyric"></div><progress></progress><div class="row"><time id="elapsed"></time>'+wave+'<time id="length"></time></div><div class="deck">'+button('prev','skip-back','上一首')+controls()+button('stop','square','停止')+'</div>':'')
       bindMusic(panel)
     }
     drawIcons();clock()
   }
   if($('#musicHint')&&$('#musicHint').textContent!==(song.hint||''))$('#musicHint').textContent=song.hint||''
   for(const label of screen.querySelectorAll('.songLink small'))label.textContent=line()
   if($('#lyric'))$('#lyric').textContent=(song.line||['loading','error'].includes(song.status))?line():''
   if($('#now progress')){
     $('#now progress').max=song.duration||1;$('#now progress').value=song.position||0
     $('#elapsed').textContent=duration(song.position||0);$('#length').textContent=duration(song.duration||0)
   }
 }
 function pageChange(id){
   screen.dataset.app=id
   displayKey=''
   update({})
 }
 async function control(a){
   const data=await api('music',a)
   update(data)
   book.render(song)
 }
 async function music(key){
   const data=await api('music',{op:'list'})
   if(!current(key))return
   scene('听歌',book.html(data.query))
   displayKey='';update(data);book.init(data)
 }
 async function preview(id){
   const origin=view.firstElementChild
   const photo=await api('photo',{id})
   if(!origin?.isConnected||$('.curtain'))return
   const pane=make('div')
   pane.className='curtain lightbox'
   pane.setAttribute('role','dialog');pane.setAttribute('aria-modal','true');pane.setAttribute('aria-label','照片详情')
   pane.innerHTML='<div class="row"><button id="backPhoto" aria-label="返回">'+icon('chevron-left')+'</button><b>'+esc(photo.source)+'</b><small>'+esc(new Date(photo.at).toLocaleString('zh-CN'))+'</small></div><img alt="照片"><button id="asWall">设为桌面壁纸</button><small>'+esc(photo.film?.title||'')+'</small><input id="caption" maxlength="240" placeholder="写一句配文…" aria-label="照片配文"><div class="row"><button class="primary" id="keepNote">'+icon('notebook-pen')+' 存入便签</button>'+(photo.source==='生图'?'<small>外部图库只读</small>':'<button id="removePhoto">'+icon('trash-2')+' 删除</button>')+'</div>'
   pane.querySelector('img').src=photo.image
   const launch=$('[data-photo="'+id+'"]')
   screen.append(pane);view.inert=true;drawIcons()
   const close=()=>{pane.remove();view.inert=false;launch?.focus()}
   $('#backPhoto').focus()
   pane.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();$('#backPhoto').click()}}
   let token
   bind('#asWall',async()=>{await setTheme({image:photo.image});if(token)await api('photo-cancel');close();toast('壁纸已更新')})
   bind('#backPhoto',()=>{close();if(token)return api('photo-cancel')})
   bind('#keepNote',async()=>{
     await api('photo-note',{id,caption:$('#caption').value,requestId:crypto.randomUUID()})
     if(token)await api('photo-cancel')
     close();toast('照片和配文已存入便签')
   })
   bind('#removePhoto',async()=>{
     if(!token){
       token=(await api('photo-prepare',{id})).token
       $('#removePhoto').textContent='确认永久删除'
       return
     }
     try{await api('photo-delete',{token,confirm:true})}finally{token=undefined;$('#removePhoto').textContent='删除'}
     close()
     await album(albumKey);toast('已删除照片')
   })
 }
 async function album(key,delta=0){
   albumKey=key
   const request=++albumRequest
   const target=Math.max(0,albumOffset+delta)
   const data=await api('album',{offset:target})
   if(!current(key)||request!==albumRequest||$('.curtain'))return
   albumOffset=target
   if(!data.items.length&&albumOffset){albumOffset=0;return album(key)}
   scene('相册','<div class="row albumHead"><b>'+data.total+' 张照片</b><button id="import">'+icon('plus')+' 收藏图片</button>'+input+'</div><div class="photos">'+
     data.items.map(i=>'<button data-photo="'+i.id+'"><img loading="lazy" alt="'+esc(i.source)+'"><small>'+esc(i.source)+'</small></button>').join('')+'</div>'+
     (!data.items.length?'<div class="emptyStickers">'+icon('images')+'<h3>留住这一刻</h3><p>导入图片，或在播放影片时抓拍。</p><div class="tools"><button id="emptyPhoto">导入图片</button><button id="photoCinema">去小电视</button></div></div>':'')+
     (data.total>12?'<div class="contentPages" role="group" aria-label="相册分页"><button id="prevPhoto" '+(albumOffset?'':'disabled')+'>上一页</button><output aria-live="polite">'+(Math.floor(albumOffset/12)+1)+' / '+Math.ceil(data.total/12)+'</output><button id="nextPhoto" '+(albumOffset+12<data.total?'':'disabled')+'>下一页</button></div>':''))
   if(delta){
     animate($('.photos'),[{transform:'translateX('+(delta>0?10:-10)+'px)',opacity:.7},{transform:'none',opacity:1}],160)
     const next=$(delta>0?'#nextPhoto':'#prevPhoto')
     if(next?.disabled)view.focus({preventScroll:true});else next?.focus({preventScroll:true})
   }
   const file=$('.albumHead input')
   bind('#import',()=>file.click());bind('#emptyPhoto',()=>file.click())
   const cinema=$('#photoCinema')
   if(cinema){if(hasApp('cinema'))bind(cinema,()=>openTab('cinema'));else cinema.remove()}
   choose(file,async image=>{await api('photo-import',{image});albumOffset=0;if(current(key))await album(key)})
   bind('#prevPhoto',()=>album(key,-12))
   bind('#nextPhoto',()=>album(key,12))
   for(const item of data.items)bind('[data-photo="'+item.id+'"]',()=>preview(item.id))
   for(const item of data.items){
     if(!current(key))return
     const img=$('[data-photo="'+item.id+'"] img')
     try{
       const {image}=await api('photo',{id:item.id})
       if(!img?.isConnected)return
       img.src=image
     }catch{img.parentElement?.remove()}
   }
 }
 async function init(data){
   setBadge(data.badge)
   if(data.preset==='sushifish')theme={mode:'light',wall:'sushifish',style:'sushifish'}
   await Promise.all([api('theme').then(look).catch(()=>look(theme)),api('music',{op:'list'}).then(update).catch(()=>{})])
 }
 function event(e){
   if(e.type==='theme')void api('theme').then(look).catch(()=>{})
   if(e.type==='music')update(e.data)
   if(e.type==='songs'){
     book.select(e)
     void control({op:'list'}).then(()=>{if(e.search&&$('#musicSearch input'))$('#musicSearch input').value=song.query}).catch(()=>{})
   }
   if(e.type==='badge')setBadge(e.badge)
   if(e.type==='footprint'||e.type==='qq'&&(!e.show||e.show.done))void refreshFoot()
   if(e.type==='captured'){toast('已存入相册');if($('.photos')&&!$('.curtain')&&!albumOffset)void album(albumKey).catch(err=>toast(err.message))}
 }
 return {init,event,setTheme,emblem,home,bindHome,wallpaper,album,music,footprint,preview,pageChange,clock}
}
