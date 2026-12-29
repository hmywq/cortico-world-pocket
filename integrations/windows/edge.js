// Runs in a private world. Arguments are JSON, never source or arbitrary selectors.
(async a=>{
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
 const short=(s,n=52)=>String(s||'').replace(/\s+/g,' ').trim().slice(0,n)
 const title=short(document.querySelector('.bpx-player-top-title,.bilibili-player-video-top-title')?.innerText||document.title,96),site=location.hostname
 const bili=/(^|\.)bilibili\.com$/.test(site)
 const visible=(el,x=0,y=0)=>{
   const r=el.getBoundingClientRect()
   if(el.checkVisibility&&!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false
   return r.width>4&&r.height>4&&r.bottom+y>1&&r.top+y<innerHeight-1&&r.right+x>1&&r.left+x<innerWidth-1
     &&el.ownerDocument.defaultView.getComputedStyle(el).visibility==='visible'
 }
 const restricted=/(^|\.)(?:passport|pay|account|mail|message|security|wallet)\.|\/(?:user|orders?|settings|oauth|inbox|messages?|billing|checkout|account|wallet|profile)(?:\/|$)/i.test(site+location.pathname)
 const rejected=()=>/检测到高危插件|页面已暂停使用|异常访问|访问频繁|访问受限|安全校验/.test(document.body?.innerText?.slice(0,2400)||'')
 const wall=()=>rejected()||/登录后(才能|方可|可观看|继续访问)|请先完成.{0,4}验证|请完成安全验证|拖动.{0,6}滑块|访问验证|人机验证|扫码登录后/.test((document.body?.innerText||'').slice(0,650))
   ||/passport\.|captcha\.|\/(?:login|captcha|verify)(?:[/?]|$)/i.test(location.host+location.pathname)
   ||Array.from(document.querySelectorAll('input[type=password],iframe[src*="captcha"],[class*="login-dialog"],[class*="geetest_panel"],[id*="captcha_container"]')).some(el=>visible(el))
 const blocked={notice:rejected()?'站点限制访问，已暂停，请主人在手机内查看提示':'需主人扫码或完成验证，已暂停操作'}
 if(wall())return blocked
 if(a.kind==='transport'){
   const v=document.querySelector('video')
   if(!v||restricted)return null
   if(a.op==='sound'){v.volume=.25;v.muted=false}
   if(a.op==='speed')v.playbackRate=a.rate
   if(['align','hold'].includes(a.op)&&Math.abs(v.currentTime-a.seconds)>.8)v.currentTime=a.seconds
   if(a.op==='start'&&v.paused)v.muted=true
   if(a.op==='pause'||a.op==='hold'||a.op==='toggle'&&!v.paused)v.pause()
   else if(['toggle','play','start','resume','align'].includes(a.op)&&v.paused)void v.play().catch(()=>{})
   return {}
 }
 if(a.kind==='media'){
   let step=0
   if(a.screen==='reels'&&site==='player.bilibili.com'){
     if(!globalThis.__pocketSwipe){
       const input=globalThis.__pocketSwipe={step:0}
       let last=-Infinity,start
       const push=dir=>{if(!input.step)input.step=dir}
       addEventListener('wheel',e=>{
         const now=performance.now()
         if(Math.abs(e.deltaY)>2&&now-last>260)push(Math.sign(e.deltaY))
         last=now
       },{passive:true})
       addEventListener('keydown',e=>{
         if(!e.repeat&&['ArrowUp','ArrowDown'].includes(e.key))push(e.key==='ArrowDown'?1:-1)
       })
       addEventListener('pointerdown',e=>{if(e.isPrimary)start=e.clientY})
       addEventListener('pointerup',e=>{
         if(e.isPrimary&&Math.abs(start-e.clientY)>48)push(Math.sign(start-e.clientY))
         start=undefined
       })
     }
     step=globalThis.__pocketSwipe.step;globalThis.__pocketSwipe.step=0
   }
   const v=Array.from(document.querySelectorAll('video')).filter(el=>el.videoWidth&&visible(el)).sort((x,y)=>Number(x.paused)-Number(y.paused))[0]
   if(!v||document.hidden||restricted)return null
   const id=bili?(location.pathname.match(/\/video\/(BV[\da-zA-Z]{10})/)?.[1]||new URL(location.href).searchParams.get('bvid')):''
   return {title,step,bvid:/^BV[\da-zA-Z]{10}$/.test(id)?id:'',page:Math.max(1,Number(new URL(location.href).searchParams.get('p'))||1),
     seconds:v.currentTime,duration:Number.isFinite(v.duration)?v.duration:0,frames:v.getVideoPlaybackQuality().totalVideoFrames,
     paused:v.paused||v.seeking||v.readyState<2,ended:v.ended}
 }
 if(restricted)
   return {notice:'涉及个人资料，只允许主人在手机上查看'}
 if(a.kind==='bookmark')return {url:location.href,title}
 if(a.kind==='visual'){
   const pages=Math.max(1,Math.ceil(document.documentElement.scrollHeight/innerHeight))
   if(a.page>pages)return {notice:'网页共 '+pages+' 屏'}
   scrollTo({top:(a.page-1)*innerHeight,behavior:'instant'})
   await wait(140)
   return {title,pages}
 }
 const refs=globalThis.__pocketRefs??=new Map()
 const touch=(x,y,dy=0)=>{
   const still=matchMedia('(prefers-reduced-motion: reduce)').matches
   const dot=document.createElement('div')
   dot.setAttribute('aria-hidden','true')
   dot.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;width:19px;height:19px;border:3px solid white;border-radius:50%;background:#bc82ff;box-shadow:0 0 0 6px #ac77ff66,0 0 26px 7px #8437ffb0;top:'+(y-12)+'px;left:'+(x-12)+'px'
   if(dy){
     const trail=document.createElement('div')
     trail.style.cssText='position:absolute;left:6px;width:7px;border-radius:8px;height:'+Math.abs(dy)+'px;'+(dy<0?'top':'bottom')+':9px;background:linear-gradient('+(dy<0?'to bottom':'to top')+',#ca93ff,#9b5dff00);box-shadow:0 0 12px #974dff88'
     dot.append(trail)
   }
   document.documentElement.append(dot)
   const end='translateY('+dy+'px)'
   if(still){dot.style.transform=end;setTimeout(()=>dot.remove(),950);return}
   const anim=dot.animate([{opacity:1,transform:'none'},{opacity:1,transform:end,offset:.76},{opacity:0,transform:end}],{duration:1000,easing:'linear'})
   anim.onfinish=anim.oncancel=()=>dot.remove()
 }
 const safe=href=>{
   try{
     const u=new URL(href,location.href)
     if(!/^https?:$/.test(u.protocol)||u.port||u.username||u.password||!u.hostname.includes('.')||
       /(?:logout|signin|login|oauth|token=|payment|checkout|purchase|delete|subscribe|orders?|messages?|account|passport)/i.test(u.href))return
     return u
   }catch{}
 }
 const searchInput=el=>el.matches('input')&&!el.readOnly&&!el.disabled&&['search','text'].includes(el.type)&&
   (el.type==='search'||/search|搜[索一下]|关键[词字]|^q$/i.test([el.name,el.placeholder,el.getAttribute('aria-label'),el.className].join(' ')))
 if(a.kind==='type'||a.kind==='tap'){
   const entry=refs.get(a.id)
   if(!entry||!entry.el.isConnected||!visible(entry.el,entry.x,entry.y))return {notice:'页面已变化，请重新 snapshot'}
   const {el,x,y}=entry,r=el.getBoundingClientRect()
   touch(x+r.left+r.width/2,y+r.top+r.height/2)
   if(a.kind==='type'){
     if(!searchInput(el)||!entry.search)return {notice:'仅可输入可见的搜索框'}
     el.focus()
     const win=el.ownerDocument.defaultView
     const set=Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype,'value').set
     let value=''
     for(const ch of a.q){
       if(!el.isConnected||!searchInput(el)||wall())return blocked
       set.call(el,value+=ch)
       el.dispatchEvent(new win.InputEvent('input',{bubbles:true,data:ch,inputType:'insertText'}))
       await wait(64)
     }
     el.dispatchEvent(new win.Event('change',{bubbles:true}))
     if(a.submit){
       await wait(230)
       if(wall())return blocked
       if(bili)return {navigate:'https://m.bilibili.com/search?keyword='+encodeURIComponent(value)}
       const form=el.form,u=form&&safe(form.action)
       if(!u||form.method!=='get'||u.origin!==location.origin||!el.name)return {notice:'已输入，仅自动提交同站的公开搜索'}
       u.searchParams.set(el.name,value)
       return {navigate:u.href}
     }
   }else if(el.matches('video')){
     if(el.paused)await el.play().catch(()=>{})
     else el.pause()
   }else if(entry.search)el.focus()
   else if(entry.card&&site==='m.bilibili.com'&&location.pathname==='/search'){
     if(short(el.innerText)!==entry.name)return {notice:'卡片已经变化，请重新 snapshot'}
     await wait(180)
     return {card:entry.name,details:entry.details,query:new URL(location.href).searchParams.get('keyword')||''}
   }
   else{
     const u=entry.href&&safe(entry.href)
     if(!u||el.href&&el.href!==entry.href)return {notice:'只可打开公开链接或操作视频'}
     await wait(180)
     const bv=/(^|\.)bilibili\.com$/.test(u.hostname)&&u.pathname.match(/^\/video\/(BV[\da-zA-Z]{10})\/?$/)
     if(bv)return {navigate:'https://player.bilibili.com/player.html?bvid='+bv[1]+'&p='+Math.max(1,Number(u.searchParams.get('p'))||1)+'&autoplay=1&muted=1&danmaku=0&refer=0'}
     return {navigate:u.href}
   }
 }
 if(a.kind==='swipe'){
   const d=a.direction==='up'?-1:1
   const near=document.elementFromPoint(innerWidth*.52,innerHeight*.55)
   let scroll=near
   while(scroll&&!(scroll.scrollHeight>scroll.clientHeight+16&&/auto|scroll/.test(getComputedStyle(scroll).overflowY)))scroll=scroll.parentElement
   const target=scroll||document.scrollingElement
   touch(innerWidth*.73,innerHeight*(d>0?.77:.23),-d*innerHeight*.45)
   target.scrollBy({top:d*target.clientHeight*.78,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
   await wait(510)
 }
 const elements=[]
 refs.clear()
 let budget=7000
 function scan(root,x=0,y=0,depth=0){
   if(!root||depth>8)return
   const walker=(root.ownerDocument||root).createTreeWalker(root,1)
   for(let el=walker.nextNode();el&&budget-->0&&elements.length<18;el=walker.nextNode()){
     if(el.shadowRoot)scan(el.shadowRoot,x,y,depth+1)
     if(!el.matches('a[href],input,video,iframe,button,[role=button],h1,h2,h3,[role=search]')||!visible(el,x,y))continue
     if(el.matches('iframe')){
       try{const r=el.getBoundingClientRect();scan(el.contentDocument,x+r.left,y+r.top,depth+1)}catch{}
       continue
     }
     const search=searchInput(el)
     if(el.matches('input')&&!search)continue
     let name=short(el.getAttribute('aria-label')||el.title||el.placeholder||el.innerText||el.querySelector('img')?.alt)
     if(/^(?:朋友|我的|历史搜索|个人中心)$|登录|扫码|验证码|发帖|评论区发表|投稿|关注$|购买|充值|支付|私信|退出登录|退出账号|发送|举报|加入购物车|订单|点赞|投币|收藏|直播打赏/.test(name))continue
     const video=el.matches('video')
     let href=el.href||''
     if(!href&&bili&&!search&&/搜索|搜一搜/.test(name))href='https://m.bilibili.com/search'
     if(href&&!safe(href))continue
     if(!name&&href&&/\/search\/?(?:\?|$)/.test(href))name='搜索'
     let group=el.parentElement,cardGroup=false
     if(el.matches('h1,h2,h3')&&site==='m.bilibili.com'&&location.pathname==='/search'&&root===document){
       for(let i=0;i<4&&group;i++,group=group.parentElement){
         if(group.querySelectorAll('h1,h2,h3').length!==1)break
         if(group.querySelector('img,picture')&&/\d+:\d\d/.test(group.innerText)){cardGroup=true;break}
       }
     }
     const card=/\/video\/(?:BV[\da-zA-Z]{10}|av\d+|\d+)/.test(href)
     const role=cardGroup?'视频封面':search?'搜索':video?(el.paused?'播放':'暂停'):card?(el.querySelector('img,picture')?'视频封面':'视频'):href?'链接':el.matches('h1,h2,h3')?'标题':''
     if(!role)continue
     if(video)name=Math.floor(el.currentTime)+' 秒'
     const id=globalThis.__pocketNext=((globalThis.__pocketNext??Math.floor(Math.random()*80))%999999)+1
     refs.set(id,{el,x,y,search,href,card:cardGroup,name,details:cardGroup?short(group.innerText,260):''})
     elements.push([id,role,name||role])
   }
 }
 scan(document)
 return {title,site,elements}
})
