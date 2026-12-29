import {loadImage} from './sticker-image.js'

export function inboxView(ui){
 const {$,api,esc,icon,drawIcons,scene,screen,bind,toast,apps}=ui
 let request=0,model,picture,pending=false,revision=-1
 const time=at=>at?new Date(at).toTimeString().slice(0,5):''
 let unread=0
 ui.unread=()=>unread
 const badge=count=>{
   unread=count
   screen.dispatchEvent(new CustomEvent('pocket:badge',{detail:{app:'qq',count}}))
 }
 const inside=()=>screen.dataset.app==='qq'&&!!$('.inbox')
 const load=async(arg={},fresh=false)=>{
   const seq=++request,rows=await api('qq-phone',arg)
   if(!inside()||seq!==request||rows.revision<revision)return
   const changed=fresh||model?.id!==rows.id||model?.masked!==rows.masked
   model=rows;revision=rows.revision
   badge(rows.count)
   if(changed||!rows.writable){picture=undefined;$('#qqText').value='';closeTray()}
   const {local,masked,locked,account,connected,threads,messages,writable,id}=rows
   $('#qqSelf').textContent=local?'本地练习':connected?'我的 QQ · '+(account||'连接中'):'QQ 暂离'
   $('#qqMask').textContent=locked?'录屏保护':masked?'隐私已开':'隐私开关'
   $('#qqMask').setAttribute('aria-pressed',String(masked))
   $('#qqMask').disabled=locked
   $('#qqCount').textContent=local?'仅在这台手机演示':('监听中 '+threads.length+' · 未读 '+rows.count)
   const contacts=$('#qqContacts')
   contacts.innerHTML=threads.map((t,i)=>'<button data-conv="'+i+'" aria-pressed="'+(t.id===id)+'">'+
    '<span class="avatar a'+i%4+'">'+esc(Array.from(t.name)[0])+'<i class="'+(t.active?'online':'')+'"></i></span>'+
    '<span class="qqWho"><strong>'+esc(t.name)+'</strong><small>'+esc(t.kind)+' · '+(t.active?'活跃':'安静')+'</small></span>'+
    (t.unread?'<em>'+Math.min(99,t.unread)+(t.unread>99?'+':'')+'</em>':'')+'</button>').join('')
   threads.forEach((t,i)=>bind('[data-conv="'+i+'"]',()=>load({op:'select',id:t.id})))
   if(changed)contacts.querySelector('[aria-pressed=true]')?.scrollIntoView?.({inline:'nearest',block:'nearest'})
   const target=threads.find(t=>t.id===id)
   $('#qqPeer').textContent=target?target.name+(target.number?'  ·  '+target.number:''):'暂无监听对象'
   $('#qqRead').hidden=!target?.unread||masked
   const chat=$('#qqMessages')
   chat.innerHTML=masked?'<p class="qqEmpty">隐私保护中<br>已隐藏名称、账号、聊天和图片</p>':
     messages.map(m=>'<article class="'+(m.right?'mine':'')+'"><p>'+esc(m.text)+(m.file?'<img alt="表情" data-file="'+esc(m.file)+'">':'')+
       '</p><small>'+time(m.at)+' '+esc(m.status)+'</small></article>').join('')||
     '<p class="qqEmpty">'+(local?'手机未连接 QQ<br>可试发文字和表情，不会对外发送':target?'等待新消息':'请在 QQ 插件中设置监听对象')+'</p>'
   for(const img of chat.querySelectorAll('img'))void loadImage(img,img.dataset.file,api)
   $('#qqWrite').hidden=!writable
   $('#qqSend').textContent=local?'试发':'发送'
   $('#qqInfo').textContent=masked?'已开启隐私保护':local?'本机练习 · 不会外发':writable?'确认后由桌宠调用 QQ，送达状态以 QQ 为准':'当前仅可查看'
   $('#qqFiles').hidden=!apps().some(a=>a.id==='stickers')
   chat.scrollTop=chat.scrollHeight
 }
 function closeTray(){
   const tray=$('#qqPick')
   if(tray){tray.replaceChildren();tray.hidden=true}
   if($('#qqAttachment'))$('#qqAttachment').hidden=!picture
 }
 async function choose(){
   const tray=$('#qqPick')
   if(!tray.hidden)return closeTray()
   const id=model.id
   const {items}=await api('stickers')
   if(!inside()||model.id!==id||model.masked)return
   tray.hidden=false
   function page(offset){
     const rows=items.slice(offset,offset+10)
     const pages=items.length>10?'<div class="qqPages"><button id="qqPrev" '+(!offset?'disabled':'')+'>上一页</button>'+
       '<small>'+((offset/10)+1)+' / '+Math.ceil(items.length/10)+'</small><button id="qqNext" '+(offset+10>=items.length?'disabled':'')+'>下一页</button></div>':''
     tray.innerHTML=pages+rows.map((i,n)=>'<button data-sendimg="'+n+'" aria-label="'+esc(i.label||i.emotion)+'"><img alt="表情"></button>').join('')||
       '<small>先去表情包库导入图片</small>'
     bind('#qqPrev',()=>page(offset-10));bind('#qqNext',()=>page(offset+10))
     for(const b of tray.querySelectorAll('[data-sendimg]')){
       const i=rows[b.dataset.sendimg]
       void loadImage(b.firstChild,i.file,api)
       b.onclick=()=>{
         picture=i.file;closeTray()
         const clear=$('#qqAttachment')
         clear.hidden=false;clear.textContent='已选 '+(i.label||i.emotion)+' ×'
         clear.onclick=()=>{picture=undefined;clear.hidden=true}
       }
     }
     tray.scrollTop=0
   }
   page(0)
 }
 async function submit(){
   if(pending||!model?.writable)return
   const input=$('#qqText'),id=model.id,text=input.value.trim(),file=picture
   if(!text&&!file)return toast('先写一句话或选一张表情')
   const target=model.threads.find(t=>t.id===id)
   if(!model.local){
     const box=$('#qqPick')
     box.hidden=false
     box.innerHTML='<div class="qqConfirm"><b>通过 QQ 发给 '+esc(target.name)+' · '+esc(target.number)+'？</b>'+
       '<p>'+esc(text)+(file?' [表情]':'')+'</p><small>收件人和内容会交给当前桌宠模型。</small><br><button id="qqCancel">取消</button><button class="primary" id="qqConfirm">确认发送</button></div>'
     bind('#qqCancel',()=>{box.hidden=true;box.replaceChildren()})
     bind('#qqConfirm',()=>{
       if(model.id!==id||input.value.trim()!==text||file!==picture||model.masked)throw Error('内容已变化，请重新确认')
       return send()
     })
   }else await send()
   async function send(){
     if(pending)return
     pending=true
     try{
       await load({op:'send',id,text,file,requestId:crypto.randomUUID()})
       if(model.id===id&&input.isConnected){
         if(input.value.trim()===text)input.value=''
         picture=undefined;closeTray()
       }
     }finally{pending=false}
   }
 }
 async function open(){
   model=undefined
   scene('QQ 消息','<section class="inbox"><div class="qqHead"><div><b id="qqSelf">正在连接…</b><small id="qqCount"></small></div>'+
     '<button id="qqMask">隐私开关</button><button id="qqRefresh" aria-label="更新监听名单">'+icon('rotate-ccw')+'</button></div>'+
     '<div id="qqContacts" aria-label="监听对象"></div><div class="row qqPeer"><strong id="qqPeer"></strong><button id="qqRead" hidden>标为已读</button></div>'+
     '<div id="qqMessages"></div><div id="qqPick" hidden></div><button id="qqAttachment" hidden></button>'+
     '<div id="qqWrite" hidden><button id="qqFiles" aria-label="发图片">'+icon('smile')+'</button><input maxlength="800" id="qqText" placeholder="发消息…" autocomplete="off"><button id="qqSend" class="primary"></button></div>'+
     '<small id="qqInfo"></small></section>')
   bind('#qqMask',()=>model&&load({op:'privacy',on:!model.masked}))
   bind('#qqRead',()=>load({op:'select',id:model.id}))
   bind('#qqRefresh',()=>load({op:'refresh'}))
   bind('#qqFiles',choose);bind('#qqSend',submit)
   $('#qqText').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('#qqSend').click()}
   await load({},true)
 }
 function event(e){
   if(e.type!=='qq-update')return
   badge(e.count)
   if(!inside()||e.revision<=revision)return
   if(e.masked){
     $('#qqMessages').replaceChildren();$('#qqContacts').replaceChildren()
     $('#qqText').value='';$('#qqPeer').textContent='';$('#qqSelf').textContent=''
     $('#qqWrite').hidden=true;picture=undefined;closeTray()
   }
   void load().catch(()=>toast('请刷新 QQ 列表'))
 }
 return {open,event,badge}
}
