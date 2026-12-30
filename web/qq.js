import {loadImage} from './sticker-image.js'

function chatHistory(root,rows,api){
 const list=root.querySelector('.qqHistory')
 list.replaceChildren()
 for(const row of rows??[]){
   const entry=list.ownerDocument.createElement('div')
   entry.className=row.side==='right'?'right':'left'
   const stack=list.ownerDocument.createElement('div')
   stack.className='qqHistoryStack'
   entry.append(stack)
   if(row.text){
     const text=list.ownerDocument.createElement('p')
     text.textContent=row.text
     stack.append(text)
   }
   if(row.side==='right'&&row.sticker){
     const img=list.ownerDocument.createElement('img')
     img.alt='表情'
     stack.append(img)
     void loadImage(img,row.sticker,api)
   }
   list.append(entry)
 }
 const chat=list.parentNode
 chat.scrollTop=chat.scrollHeight
}

// Keep the chosen image in the DOM while loading. A stale response cannot change a new drawer.
function prepareTray(tray,file,api,reduced){
 const grid=tray.querySelector('.qqGrid'),target=grid.firstElementChild
 void loadImage(target.querySelector('img'),file,api)
 if(reduced())return
 void api('qq-tray').then(files=>{
   if(!Array.isArray(files)||!grid.isConnected||!tray.hidden||!target.parentNode)return
   for(const name of files.slice(0,11)){
     const cell=grid.ownerDocument.createElement('div')
     cell.innerHTML='<img alt="">'
     if(grid.children.length<=9)target.before(cell)
     else grid.append(cell)
     void loadImage(cell.firstChild,name,api)
   }
 }).catch(()=>{})
}

export function qqView({$,api,screen,drawIcons,icon,reduced,highlight,animate}){
 let expiry,timer,previous,leaving,scrollFrame
 function cancel(){
   clearTimeout(timer)
   if(scrollFrame)cancelAnimationFrame(scrollFrame)
   scrollFrame=undefined
 }
 // Native smooth scrolling takes longer for taller bubbles. Finish with the send animation.
 function scrollToEnd(node,duration){
   const from=node.scrollTop,end=node.scrollHeight-node.clientHeight
   if(end<=from||reduced()){node.scrollTop=end;return}
   const start=performance.now()
   const scroll=now=>{
     const progress=Math.min(1,Math.max(0,(now-start)/duration))
     node.scrollTop=from+(end-from)*(1-(1-progress)**3)
     if(progress<1)scrollFrame=requestAnimationFrame(scroll)
   }
   scrollFrame=requestAnimationFrame(scroll)
 }
 function hide(){
   clearTimeout(expiry);cancel()
   previous=undefined
   const el=$('#qqStage')
   if(!el||leaving)return
   leaving=animate(el,[{opacity:1,transform:'none'},{opacity:0,transform:'translateY(14px) scale(.97)'}],155)
   if(leaving)leaving.onfinish=()=>{el.remove();leaving=undefined}
   else el.remove()
 }
 return show=>{
   if(!show||show.until<=Date.now())return hide()
   leaving?.cancel();leaving=undefined
   clearTimeout(expiry)
   expiry=setTimeout(hide,show.until-Date.now())
   const clock=show.app==='clock',file=show.sticker
   const heading=clock?'QQ 提醒':show.label||(show.target&&show.target!=='QQ'?'QQ '+show.target:'QQ 消息')
   let el=$('#qqStage')
   const prior=previous
   previous=show
   const continuing=el&&prior&&prior.at===show.at&&prior.kind===show.kind
   const same=continuing&&prior.draft===show.draft&&prior.text===show.text&&prior.sticker===file
   const fromDraft=continuing&&prior.draft
   if(!same)cancel()
   if(!el){
     $('.boot')?.remove()
     el=screen.ownerDocument.createElement('section')
     el.id='qqStage'
     screen.append(el)
     animate(el,[{opacity:.6,transform:'translateX(18px)'},{opacity:1,transform:'none'}])
   }
   const photo=file?.startsWith('image-')||show.kind==='选取图片'
   const media=photo?'图片':'表情'
   const rebuild=!same&&!fromDraft
   if(rebuild){
     el.innerHTML='<header><button class="bare" aria-label="收起消息演出">'+icon('chevron-left')+'</button><b>'+(clock?'闹钟':'消息')+'</b><small>QQ 演出</small></header>'+
      '<div class="conversation"><div class="qqBadge">'+icon(clock?'alarm-clock':photo?'image':'message-circle')+'</div><div><strong></strong><small>仅在本机短暂显示</small></div><span class="qqPhase"></span></div>'+
      '<div class="chatBody"><time></time><div class="qqHistory"></div><div class="utterance" hidden><div class="chatStack"><p class="qqBubble"></p></div><b class="starFace" aria-hidden="true">'+(screen.dataset.style==='sushifish'?icon('waves'):'✦')+'</b></div></div>'+
      '<div class="composer"><i class="qqFace">'+icon('smile')+'</i><span></span><b>'+icon('send')+'</b></div>'
     el.querySelector('button').onclick=()=>{hide();void api('qq-dismiss').catch(()=>{})}
     el.querySelector('time').textContent=new Date(show.at).toTimeString().slice(0,5)
     drawIcons()
   }
   el.querySelector('strong').textContent=heading
   const phase=el.querySelector('.qqPhase'),row=el.querySelector('.utterance')
   const composer=el.querySelector('.composer'),input=composer.querySelector('span')
   const button=composer.querySelector('b'),bubble=row.querySelector('.qqBubble')
   const chat=el.querySelector('.chatBody')
   const bottom=()=>{chat.scrollTop=chat.scrollHeight}
   const write=value=>{
     input.textContent=value
     input.scrollTop=input.scrollHeight
     bottom()
   }
   const status=()=>{phase.textContent=previous.done?'动作结束':previous.kind}
   if(rebuild||JSON.stringify(prior?.history)!==JSON.stringify(show.history))chatHistory(el,show.history,api)
   if(same){
     if(!row.hidden)status()
     return
   }
   let tray=el.querySelector('.qqTray')
   if(tray&&prior?.sticker!==file){tray.remove();tray=null}
   if(file&&!tray){
     tray=el.ownerDocument.createElement('div')
     tray.className='qqTray'
     tray.hidden=true
     tray.innerHTML='<div class="qqGrid"><div class="target"><img alt="'+media+'"><b>'+icon('check')+'</b></div></div><i class="finger"></i>'
     el.append(tray);drawIcons()
     prepareTray(tray,file,api,reduced)
   }
   composer.hidden=clock
   if(show.draft){
     phase.textContent='正在输入…'
     input.classList.toggle('typing',!reduced())
     write(show.text??'')
     return
   }
   const text=show.text||(file?'':show.kind)
   const target=tray?.querySelector('.target'),img=target?.querySelector('img')
   function post(){
     button.classList.remove('sending')
     input.classList.remove('typing')
     input.textContent='发消息…'
     if(text)bubble.textContent=text
     else bubble.remove()
     if(tray){
       tray.hidden=true
       const card=el.ownerDocument.createElement('div')
       card.className='qqSticker'
       card.append(img)
       row.querySelector('.chatStack').append(card)
       tray.replaceChildren()
     }
     row.hidden=false
     status()
     scrollToEnd(chat,150)
     animate(row,[{opacity:0,transform:'translateY(22px) scale(.94)'},{opacity:1,transform:'none'}],170)
   }
   function send(){
     phase.textContent=show.kind
     button.classList.add('sending')
     highlight('点按发送','.composer b')
     timer=setTimeout(post,110)
   }
   function pick(){
     phase.textContent='选中'+media
     target.classList.add('picked')
     highlight('选中'+media,'.qqTray .picked')
     animate(img,[{transform:'scale(.95,1.05)'},{transform:'scale(1.11,.89)'},{transform:'scale(.96,1.04)'},{transform:'none'}],185)
     timer=setTimeout(send,190)
   }
   function swipe(){
     const grid=tray.querySelector('.qqGrid')
     if(grid.scrollHeight>grid.clientHeight){
       scrollToEnd(grid,190)
       animate(tray.querySelector('.finger'),[
         {opacity:0,transform:'translateY(28px)'},{opacity:1,offset:.2},
         {opacity:1,offset:.72},{opacity:0,transform:'translateY(-38px)'}],215)
     }
     timer=setTimeout(pick,220)
   }
   function select(){
     input.classList.remove('typing')
     if(!tray)return send()
     phase.textContent='挑选'+media
     highlight('打开表情','.qqFace')
     timer=setTimeout(()=>{
       tray.hidden=false
       bottom()
       animate(tray,[{opacity:0,transform:'translateY(16px)'},{opacity:1,transform:'none'}],135)
       timer=setTimeout(swipe,140)
     },80)
   }
   if(reduced()||!file&&(!show.text||show.text==='内容已隐藏'))return post()
   if(fromDraft||!text){
     write(text)
     timer=setTimeout(select,fromDraft?85:50)
     return
   }
   phase.textContent='正在输入'
   input.classList.add('typing')
   const chars=Array.from(text)
   // Advance by elapsed time, leaving room for the sticker drawer and send animation.
   const steps=Math.min(file?9:20,chars.length),gap=Math.min(70,(file?130:330)/Math.max(1,steps-1))
   const start=performance.now()+20
   let step=0
   function type(){
     step=Math.max(step+1,1+Math.floor((performance.now()-start)/gap))
     write(chars.slice(0,Math.ceil(chars.length*step/steps)).join(''))
     timer=step<steps?setTimeout(type,Math.max(0,start+step*gap-performance.now())):setTimeout(select,35)
   }
   timer=setTimeout(type,20)
 }
}
