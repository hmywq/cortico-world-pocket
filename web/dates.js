const stamp=ms=>new Date(ms).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'})
const value=ms=>new Date(ms+28800000).toISOString().slice(0,16)
const episode=s=>{
 const m=/^(BV[0-9a-zA-Z]{10})(?:[:：](\d{1,4}))?$/.exec(s)
 if(!m)throw Error('请输入 BV 号，分 P 写成 BV号:2')
 return {bvid:m[1],page:Number(m[2]||1)}
}
export async function dateRoom(ui,call,{history,books},refresh){
 const {$,bind,esc,icon,toast,drawIcons}=ui
 const box=$('#cinemaExtra')
 const room=(action,a)=>call('room',{action,...a})
 const dates=(action,a)=>call('dates',{action,...a})
 const [{plans,alarms},{stage,waiting}]=await Promise.all([dates('list'),room('info')])
 if(!box?.isConnected)return
 const choices=new Map()
 for(const {film} of history)if(film.bvid)choices.set(film.bvid+':'+(film.page||1),film.title)
 for(const b of books){
   const u=new URL(b.url),m=/^\/video\/(BV[0-9a-zA-Z]{10})\/?$/.exec(u.pathname)
   if(m&&/^(?:www\.|m\.)?bilibili\.com$/.test(u.hostname))choices.set(m[1]+':'+(u.searchParams.get('p')||1),b.title)
 }
 const options=[...choices].slice(0,20)
 const local=stage?'双宠舞台 · '+(stage.role==='host'?'主位':'副位'):'两台手机 · 本机配对'
 const planned=plans.filter(p=>!p.done)
 const cards=plans.map((p,i)=>'<section class="dateCard appointment"><small>'+(p.done?'已到点':'待开播')+' · '+stamp(p.at)+(p.remind?' · 提前提醒':'')+'</small>'+
  '<strong>和 '+esc(p.partner)+' 一起看</strong><span>'+esc(p.items[0].bvid)+' · '+p.items.length+' 部</span><div class="row">'+
  '<button class="accent" data-go="'+i+'">开播</button><button data-pair="'+i+'">合屏</button><button data-invite="'+i+'">QQ 约主人</button><button data-cancel="'+i+'">'+(p.done?'移除':'取消')+'</button></div><small data-reply="'+i+'" role="status"></small></section>').join('')
 box.innerHTML='<div class="dateRoom"><header class="dateHero"><small>POCKET CINEMA · '+String(planned.length).padStart(2,'0')+'</small><h2>约一场小电影</h2><span>'+local+'</span>'+icon('clapperboard')+'</header>'+
   (waiting?'<div class="dateCard"><strong>等伙伴加入…</strong><button id="cancelRoom">取消配对</button></div>':'')+cards+
   '<section class="dateCard"><b>01　选片 · 公开 B 站视频</b>'+
   (options.length?'<select id="datePick" aria-label="从最近和书签选片"><option value="">从最近和书签添加</option>'+options.map(([id,title])=>'<option value="'+esc(id)+'">'+esc(title)+'</option>').join('')+'</select>':'')+
   '<input aria-label="公开片单" id="dateList" maxlength="400" placeholder="输入 BV 号，多部用逗号隔开">'+
   '<div class="row"><input id="myNick" aria-label="我的昵称" maxlength="16" value="我"><input id="peerNick" maxlength="16" aria-label="伙伴昵称" placeholder="伙伴昵称"></div>'+
   '<div class="row"><button id="nowSolo">单人放映</button><button id="hostMovie" class="accent">'+icon('screen-share')+' 等伙伴合屏</button></div></section>'+
   '<section class="dateCard"><b>02　约片闹钟</b>'+
   (alarms.length?'<select id="dateAlarm" aria-label="使用原生提醒时间"><option value="">自选时间</option>'+alarms.map((a,i)=>'<option value="'+i+'">原生闹钟 · '+stamp(a.at)+'</option>').join('')+'</select>':'')+
   '<input type="datetime-local" aria-label="开播时间" id="dateAt" value="'+value(Date.now()+1800000)+'">'+
   '<label class="early"><input type="checkbox" id="dateRemind">提前 5 分钟提醒</label>'+
   '<button id="saveDate" class="accent">'+icon('alarm-clock')+' 存入手机闹钟</button><small>北京时间 · 到点只在手机内提醒，点「开播」再看</small></section>'+
   '<section class="dateCard"><b>03　加入同看</b>'+
   (stage?'<button id="autoPair">按舞台主副位自动配对</button>':'')+
   '<div class="row"><input id="joinCode" aria-label="配对码" maxlength="48" autocomplete="off" placeholder="对方的一次性配对码"><button id="joinMovie">加入</button></div>'+
   '<small>仅限这台电脑。两边各自播放公开片源。</small></section></div>'
 drawIcons()
 const name=()=>$('#myNick').value.trim()
 const items=()=>{
   const ids=$('#dateList').value.trim().split(/[\s,，]+/).filter(Boolean)
   if(!ids.length||ids.length>20)throw Error('请先选择 1 到 20 部公开视频')
   return ids.map(episode)
 }
 if($('#datePick'))$('#datePick').onchange=e=>{
   const field=$('#dateList')
   if(e.target.value)field.value=[field.value,e.target.value].filter(Boolean).join('，')
   e.target.value=''
 }
 if($('#dateAlarm'))$('#dateAlarm').onchange=e=>{
   const a=alarms[e.target.value]
   $('#dateAt').disabled=!!a
   if(a)$('#dateAt').value=value(a.at)
 }
 bind('#saveDate',async()=>{
   const alarm=alarms[$('#dateAlarm')?.value]
   const at=alarm?.at??Date.parse($('#dateAt').value+':00+08:00')
   const input={at,items:items(),partner:$('#peerNick').value.trim()||'伙伴',alarm:alarm?.id,remind:$('#dateRemind').checked}
   if(!Number.isFinite(at)||at<=Date.now())return toast('请选择未来的开播时间')
   await dates('add',{input});await refresh();toast('约片已存入手机闹钟')
 })
 bind('#nowSolo',()=>room('single',{items:items(),name:name()}))
 async function pair(action,id){
   const host=action==='host'||action==='stage'&&stage.role==='host'
   const r=id?await dates('host',{name:name(),id}):await room(action,{name:name(),items:host?items():undefined,code:$('#joinCode').value})
   if(!r?.waiting||!box.isConnected)return
   box.innerHTML='<section class="dateCard waiting">'+icon('screen-share')+'<h2>等伙伴入座</h2>'+
    (r.code?'<small>在另一台手机的约片页输入</small><strong>'+esc(r.code)+'</strong>':'<strong>在副位手机点舞台自动配对</strong>')+
    '<small>本机有效 · 两分钟后过期</small><button id="cancelRoom">取消配对</button></section>'
   drawIcons();bind('#cancelRoom',()=>room('cancel'))
 }
 bind('#hostMovie',()=>pair('host'));bind('#autoPair',()=>pair('stage'))
 bind('#joinMovie',()=>pair('join'));bind('#cancelRoom',()=>room('cancel'))
 plans.forEach(({id},i)=>{
   bind('[data-pair="'+i+'"]',()=>pair('host',id))
   bind('[data-go="'+i+'"]',()=>dates('start',{id}))
   bind('[data-cancel="'+i+'"]',async e=>{
     if(e.currentTarget.textContent!=='确定移除'){e.currentTarget.textContent='确定移除';return}
     await dates('cancel',{id});await refresh()
   })
   bind('[data-invite="'+i+'"]',async e=>{
     const b=e.currentTarget
     const r=await dates('invite',{id,confirm:b.dataset.confirm==='yes'})
     if(!b.isConnected)return
     b.dataset.confirm=r.confirm?'yes':'no';b.textContent=r.confirm?'确认提交':'QQ 约主人'
     $('[data-reply="'+i+'"]').textContent=r.message
   })
 })
}
