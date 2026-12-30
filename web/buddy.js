const names=['愉悦','松弛','委屈','怒气','精力','倾诉']
const pad=n=>String(n).padStart(2,'0')
function clock(f){
 const elapsed=f.spent+(f.paused?0:Math.max(0,Date.now()-f.start))
 const seconds=f.target?Math.max(0,Math.ceil((f.target-elapsed)/1000)):Math.floor(elapsed/1000)
 return (seconds>=3600?pad(Math.floor(seconds/3600))+':':'')+pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60)
}
function atmosphere(axes,d){
 if(!axes)return d.focus?'一起静下来':d.game?'落子有声':d.latest==='听歌'?'听着歌呢':d.count?'今天很充实':'陪你慢慢来'
 const [joy,calm,hurt,anger,energy,social]=axes
 return anger>60?'想缓一缓':hurt>50?'想被抱抱':energy<30?'有点困了':joy<35?'想静一静':joy>=75?'心情明亮':calm>65?'悠然自在':social>68?'想聊聊天':'平静放松'
}
const face='<svg viewBox="0 0 60 60" aria-hidden="true" class="puff"><circle cx="30" cy="30" r="29" fill="#ffffff24"/>'+
 '<path d="M10 30Q7 7 15 12L24 19Q30 17 36 19L46 12Q52 7 50 31Q56 49 30 49Q4 49 10 30" fill="#fff4da"/>'+
 '<path d="M13 23L14 16L20 21M40 21L46 16L47 24" fill="#f9ac98"/><path d="M18 32q3 -4 6 0M36 32q3 -4 6 0M26 36q2 4 4 0q2 4 4 0" fill="none" stroke="#55344d" stroke-width="2.1" stroke-linecap="round"/>'+
 '<path d="M16 36h4m20 0h4" stroke="#faaca2" stroke-width="3.5" stroke-linecap="round"/><path d="M48 2l2 5 5 2-5 2-2 5-2-5-5-2 5-2" fill="#ffe8a8"/></svg>'

const whale='<svg viewBox="0 0 60 60" aria-hidden="true" class="puff whale"><circle cx="30" cy="30" r="29" fill="#78dcff2e"/>'+
 '<path fill="#8be2f6" d="M6 33C6 17 28 13 37 25Q47 36 48 24Q42 22 42 15Q48 15 51 21Q54 16 59 17Q59 24 53 26C53 54 6 55 6 33Z"/>'+
 '<path fill="#effeff" d="M6 34Q20 43 39 36Q47 34 51 29C45 51 9 53 6 34Z"/>'+
 '<path fill="#3a9fc8" d="M25 33Q31 32 35 41Q27 42 25 33Z"/><circle cx="17" cy="30" r="2.1" fill="#0a325a"/>'+
 '<path d="M11 35q3 3 6 0" fill="none" stroke="#125079" stroke-width="1.6" stroke-linecap="round"/>'+
 '<path d="M24 15q-1-6-7-5m9 5q3-8 7-5" fill="none" stroke="#c3fff4" stroke-width="2.6" stroke-linecap="round"/>'+
 '<circle cx="10" cy="16" r="2" fill="#9af5eb"/><circle cx="37" cy="12" r="1.5" fill="#e9ffff"/></svg>'

export function companionView(ui){
 const {$,api,view,bind,icon,drawIcons,esc,openTab,apps,toast}=ui
 const has=id=>apps().some(a=>a.id===id)
 let seq=0,timer,moodTimer,axes,minutes=25
 function leave(){seq++;clearInterval(timer);clearTimeout(moodTimer)}
 function updateTime(f){
   clearInterval(timer)
   if(!f)return
   const time=$('[data-duration]')
   if(!time)return
   const update=()=>{
     if(!time.isConnected){clearInterval(timer);return}
     time.textContent=clock(f)
   }
   update()
   if(!f.paused)timer=setInterval(update,500)
 }
 function renderWidget(el,d){
   const {focus:f,summary,count,game,latest,prefs}=d
   el.hidden=!prefs.widget
   if(el.hidden){el.replaceChildren();return}
   const status=f?(f.paused?'已暂停':f.target?'番茄钟':'自由专注')+' <span data-duration></span>':game?'正在对弈':summary||'安静陪伴中'
   const bars=axes?'<span class="six">'+axes.map((n,i)=>'<span><b>'+n+'</b><i style="--v:'+n+'%"></i>'+names[i]+'</span>').join('')+'</span>':''
   el.innerHTML='<button id="buddy" aria-label="陪伴状态，打开书房"><span class="buddyTop">'+face+whale+
    '<span class="buddyCopy"><small>'+(axes?'情绪与记忆 1.7':'本机陪伴')+' · 免截图</small><strong>'+status+'</strong></span>'+
    (prefs.bubble?'<span class="whisper">'+atmosphere(axes,d)+'</span>':'')+'</span>'+bars+'</button>'+
    '<button id="buddyFoot">'+icon('footprints')+' 今日 '+count+' 次<span>'+esc(latest||'新的一天')+'</span>'+icon('chevron-right')+'</button>'
   bind('#buddy',()=>openTab(has('study')?'study':'about'))
   bind('#buddyFoot',()=>openTab(has('footprint')?'footprint':'store'))
   drawIcons();updateTime(f)
 }
 function renderFocus(el,d){
   const f=d.focus
   if(!f&&el.querySelector('input')){
     el.querySelector('.readingClock small:last-child').textContent=d.focusSummary||'收起手机也能计时'
     return
   }
   el.innerHTML='<div class="readingClock"><div><small>'+icon('moon')+' 免截图陪伴 · 静音</small>'+
     (f?'<strong data-duration></strong><small>'+(f.target?'番茄钟':'自由专注')+(f.paused?' · 已暂停':' · 专注中')+'</small>':
       '<strong>专注一会儿</strong><small>'+esc(d.focusSummary||'收起手机也能计时')+'</small>')+'</div>'+
     '<div class="clockActions">'+(f?'<button id="resumeFocus">'+icon(f.paused?'play':'pause')+(f.paused?' 继续':' 暂停')+'</button><button id="finishFocus">结束并记录</button><button id="cancelFocus">放弃本次</button>':
       '<label><input type="number" min="1" max="180" id="minutes" aria-label="专注分钟数" value="'+minutes+'"> 分钟</label>'+
       '<button id="startFocus">'+icon('play')+' 番茄钟</button><button id="freeFocus">自由专注</button>')+'</div></div>'
   const run=async(op,args={})=>{
     const result=await api('companion',{op,...args})
     if(el.isConnected)renderFocus(el,result)
     if(op==='finish')toast('已记入今日足迹')
   }
   bind('#startFocus',()=>{
     const n=$('#minutes').valueAsNumber
     if(!Number.isInteger(n)||n<1||n>180)return toast('请填写 1 到 180 的整数分钟')
     minutes=n
     return run('start',{mode:'pomodoro',minutes})
   })
   bind('#freeFocus',()=>run('free'))
   bind('#resumeFocus',()=>run(f.paused?'resume':'pause'))
   bind('#finishFocus',()=>run('finish'))
   bind('#cancelFocus',e=>{
     if(e.currentTarget.textContent==='确认放弃')return run('cancel')
     e.currentTarget.textContent='确认放弃'
   })
   drawIcons();updateTime(f)
 }
 function renderPrefs(el,{prefs}){
   el.innerHTML='<strong>陪伴与隐私</strong>'+[['widget','桌面陪伴状态'],['bubble','情绪气泡'],['share','同步数字经历分类']].map(([key,title])=>
    '<button data-pref="'+key+'" role="switch" aria-checked="'+prefs[key]+'">'+title+'<i></i></button>').join('')+
    '<small>仅向本机已启用的「情绪与记忆」传递类别，开启录屏隐私保护时暂停。关闭桌面状态会停止展示六轴。</small>'
   for(const el of view.querySelectorAll('[data-pref]'))bind(el,async()=>{
     await api('companion',{op:'settings',key:el.dataset.pref,on:el.getAttribute('aria-checked')!=='true'})
     await refresh()
   })
 }
 async function refresh(){
   const el=$('#buddySlot,#focusSlot,#companionPrefs')
   if(!el)return
   const round=++seq
   const live=()=>round===seq&&el.isConnected
   const d=await api('companion',{op:'state'}).catch(()=>null)
   if(!d||!live())return
   if(el.id==='companionPrefs')return renderPrefs(el,d)
   if(el.id==='focusSlot')return renderFocus(el,d)
   renderWidget(el,d)
   if(!d.prefs.widget){axes=undefined;return}
   const mood=await api('mood').catch(()=>null)
   if(!live())return
   axes=mood?.axes
   renderWidget(el,d)
   clearTimeout(moodTimer)
   moodTimer=setTimeout(()=>{if(live())void refresh()},60000)
 }
 function study(tab){
   if(!apps().some(app=>app.id==='study'&&!app.plugin))return
   $('#title').textContent='口袋书房'
   view.insertAdjacentHTML('afterbegin','<section id="focusSlot"></section><div class="shelves">'+
    [['notes','notebook-pen','本地便签'],['memory','library','记忆与交接']].map(([id,ic,name])=>
    '<button data-shelf="'+id+'" aria-pressed="'+(id===tab)+'">'+icon(ic)+name+'</button>').join('')+'</div>')
   for(const el of view.querySelectorAll('[data-shelf]'))bind(el,async()=>{
     const id=el.dataset.shelf
     if(!has(id)){
       await openTab('store')
       $('[data-install="'+id+'"]')?.scrollIntoView({block:'center'})
       toast('请先安装「'+(id==='memory'?'记忆':'便签')+'」，已有数据会保留')
     }else return openTab(id)
   })
   drawIcons()
   void refresh()
 }
 function event(e){
   if(e.type==='companion'||e.type==='footprint'||e.type==='arcade'&&$('#buddySlot'))void refresh()
 }
 return {study,refresh,event,leave}
}
