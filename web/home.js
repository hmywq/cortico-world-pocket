import {fileData} from './life.js'
const shortcuts=[['cinema','tv-minimal-play','看视频'],['arcade','gamepad-2','玩游戏'],['music','music-2','听音乐'],['album','images','看相册']]
const tones={study:3,arcade:4,about:9,store:2,qq:2,notes:0,clock:6,music:4,album:8,footprint:7,stickers:3,cinema:1,browser:5,memory:7,wallpaper:5}
export const defaults=()=>({dock:['qq','cinema','browser','about'],hidden:[],order:[],names:{},icons:{},blur:0,shade:18,opacity:82,glass:54})
export function sortedApps(list,skin){
 const rank=id=>skin.order.includes(id)?skin.order.indexOf(id):1e4
 return [...list,{id:'wallpaper',name:'壁纸',icon:'palette'}].sort((a,b)=>rank(a.id)-rank(b.id))
}
export function tile(a,skin,{icon,esc}){
 const img=skin.icons[a.id]
 return '<span class="tile tone'+(tones[a.id]??3)+'">'+(img?'<img alt="" src="'+esc(img)+'">':icon(a.icon))+'</span>'
}
export function homeScreen(ui){
 const {$,screen,view,api,life,bind,openTab,scene,esc,icon,toast,apps,current,editor}=ui
 let skin=defaults(),page=0
 const badges=new Map()
 const has=id=>apps().some(a=>a.id===id)
 function apply(next){
   skin=next
   screen.style.setProperty('--fog',skin.blur+'px')
   screen.style.setProperty('--shade',skin.shade/100)
   screen.style.setProperty('--opacity',skin.opacity+'%')
   screen.style.setProperty('--panel-alpha',skin.glass+'%')
 }
 const load=async()=>apply(await api('layout').catch(()=>defaults()))
 const save=async next=>apply(await api('layout',{value:next}))
 function badge(id,n=1){
   if(!has(id))return
   badges.set(id,n)
   for(const el of screen.querySelectorAll('[data-launch]')){
     if(el.dataset.launch!==id)continue
     el.querySelector('.unread')?.remove()
     if(!n)continue
     const dot=el.ownerDocument.createElement('b')
     dot.className='unread';dot.textContent=n>99?'99+':String(n);el.querySelector('.tile').append(dot)
     ui.animate(el,[{transform:'translateY(0)'},{transform:'translateY(-6px)'},{transform:'translateY(0)'}],250)
   }
 }
 screen.addEventListener('pocket:badge',e=>{
   const {app,count}=e.detail||{}
   if(Number.isSafeInteger(count)&&count>=0)badge(app,count)
 })
 function launch(a){
   return '<button data-launch="'+a.id+'" data-open="'+a.id+'">'+tile(a,skin,ui)+'<strong>'+esc(skin.names[a.id]||a.name)+'</strong></button>'
 }
 let pageMotion
 function switchPage(p,manual=false){
   if(manual&&p===page)return
   const previous=page
   page=p
   const widgets=$('.widgetsPage'),grid=$('.appgrid')
   widgets.hidden=!page
   $('#buddySlot').classList.toggle('second',!!page)
   grid.hidden=!!page
   for(const b of view.querySelectorAll('[data-page]'))b.setAttribute('aria-current',String(Number(b.dataset.page)===page))
   const next=page?widgets:grid
   next.scrollTop=0
   pageMotion?.cancel()
   if(manual)pageMotion=ui.animate?.(next,[{transform:'translateX('+(p>previous?10:-10)+'px)',opacity:.7},{transform:'none',opacity:1}],160)
 }
 async function render(key){
   const data=has('notes')?await api('notes'):{items:[]}
   if(!current(key))return
   if(data.rev!=null)ui.revision(data.rev)
   const list=sortedApps(apps(),skin).filter(a=>!skin.hidden.includes(a.id))
   const dock=skin.dock.map(id=>list.find(a=>a.id===id))
   const note=data.items[0]
   const recent=has('notes')?'<section class="recent glass"><button class="entry" id="jot">'+icon('notebook-pen')+'<strong>'+esc(note?.text.slice(0,48)||'随手记一点…')+'</strong></button><button class="bare" id="first" aria-label="新建便签">'+icon('plus')+'</button></section>':''
   const quick=shortcuts.filter(([id])=>list.some(a=>a.id===id)).map(([id,ic,label])=>
     '<button data-open="'+id+'">'+icon(ic)+label+'</button>').join('')
   scene('主屏幕',(quick?'<div class="playShortcuts" role="group" aria-label="常用玩法">'+quick+'</div>':'')+'<section id="buddySlot" hidden></section><div class="appgrid">'+list.filter(a=>!dock.includes(a)).map(launch).join('')+'</div>'+
    '<section class="widgetsPage" hidden>'+life.home(has)+recent+'<button id="editHome">'+icon('sliders-horizontal')+' 编辑桌面</button></section>'+
    '<div class="pages" role="group" aria-label="主屏幕分页"><button data-page="0">应用</button><button data-page="1">小组件</button></div>'+
    '<div class="dock">'+dock.map(a=>a?launch(a):'<button class="emptyDock" aria-label="设置空槽">'+icon('plus')+'</button>').join('')+'</div>')
   switchPage(0)
   for(const b of view.querySelectorAll('[data-launch],.playShortcuts button,.sky,#trail,.emptyDock,#editHome'))bind(b,()=>{
     const id=b.dataset.open||'about'
     if(id!=='qq'||!ui.unread?.())badge(id,0)
     return openTab(id==='wallpaper'?'about':id)
   })
   for(const [id,n] of badges)badge(id,n)
   for(const b of view.querySelectorAll('[data-page]'))bind(b,()=>switchPage(Number(b.dataset.page),true))
   bind('#jot',async()=>{await openTab('notes');await editor(note)})
   bind('#first',async()=>{await openTab('notes');await editor()})
   ui.rename();life.bindHome();void ui.companion.refresh()
 }
 const cancelSwipeClick=e=>{e.preventDefault();e.stopImmediatePropagation()}
 let start
 view.addEventListener('pointerdown',e=>{start={x:e.clientX,y:e.clientY,widgets:$('.widgetsPage')}})
 view.addEventListener('pointercancel',()=>{start=null})
 view.addEventListener('pointerup',e=>{
   const from=start
   start=null
   if(!from?.widgets?.isConnected)return
   if(Math.abs(e.clientX-from.x)>54&&Math.abs(e.clientY-from.y)<60){
     switchPage(e.clientX<from.x?1:0,true)
     view.addEventListener('click',cancelSwipeClick,{capture:true,once:true})
     setTimeout(()=>view.removeEventListener('click',cancelSwipeClick,true),0)
   }
 })
 for(const type of ['dragover','drop'])screen.addEventListener(type,async e=>{
   if(!['about','home'].includes(screen.dataset.app))return
   e.preventDefault()
   if(type!=='drop'||!e.dataTransfer?.files?.length)return
   try{await life.setTheme({image:await fileData(e.dataTransfer.files[0],6)});toast('壁纸已更新')}catch(err){toast(err.message)}
 })
 apply(skin)
 return {render,badge,apply,save,load,skin:()=>skin}
}
