import {tile,sortedApps,defaults} from './home.js'
import {fileData} from './life.js'
import pkg from '../package.json' with {type:'json'}

export const phoneVersion='v'+pkg.version

async function thumbnail(file){
 const image=new Image()
 image.src=await fileData(file)
 await image.decode()
 const c=document.createElement('canvas');c.width=c.height=144
 const d=Math.min(image.width,image.height)
 c.getContext('2d').drawImage(image,(image.width-d)/2,(image.height-d)/2,d,d,0,0,144,144)
 return c.toDataURL('image/webp',.85)
}
const fileInput='<input type="file" accept="image/png,image/webp,image/jpeg" hidden>'
export function customization(ui,home){
 const {$,view,api,life,bind,esc,icon,drawIcons,apps,toast,scene,current,openTab}=ui
 let selected
 function style(){
   const skin=structuredClone(home.skin())
   const all=sortedApps(apps(),skin)
   const item=all.find(a=>a.id===selected)??all[0]
   const id=selected=item.id
   const hidden=skin.hidden.includes(id)
   const slot=skin.dock.indexOf(id)
   const area=$('#personal')
   const sliders=[['opacity','图标透明度',0,90],['glass','卡片透明度',0,90],['blur','壁纸模糊',0,18],['shade','暗角',0,85]]
   const value=k=>['opacity','glass'].includes(k)?100-skin[k]:skin[k]
   area.innerHTML='<div class="wallSample"><div class="wall">'+$('.wall').innerHTML+'</div><div class="dock">'+all.slice(0,4).map(a=>tile(a,skin,ui)).join('')+'</div></div>'+
    '<div class="levels">'+sliders.map(([k,name,min,max])=>'<label>'+name+'<output>'+value(k)+(k==='blur'?'px':'%')+'</output><input type="range" data-level="'+k+'" value="'+value(k)+'" min="'+min+'" max="'+max+'"></label>').join('')+'</div>'+
    '<div class="row"><b>图标与排列</b><button id="resetSkin">'+icon('rotate-ccw')+' 重置桌面</button></div>'+
    '<div class="picker">'+all.map(a=>'<button aria-pressed="'+(id===a.id)+'" data-edit="'+a.id+'" title="'+esc(a.name)+'">'+tile(a,skin,ui)+'<small>'+esc(skin.names[a.id]||a.name)+'</small></button>').join('')+'</div>'+
    '<div class="row"><input id="appName" maxlength="16" aria-label="图标名称" value="'+esc(skin.names[id]||item.name)+'"><button id="saveApp">改名</button><button id="iconPick">换图</button>'+fileInput+'</div>'+
    '<div class="tools"><button id="prevIcon">前移</button><button id="nextIcon">后移</button><button id="hideIcon">'+(hidden?'显示':'隐藏')+'</button><button id="clearIcon">还原图标</button></div>'+
    '<label class="slot">固定到 Dock <select id="slot" aria-label="固定到 Dock">'+['不固定','第 1 格','第 2 格','第 3 格','第 4 格'].map((t,i)=>'<option value="'+(i-1)+'" '+(slot===i-1?'selected':'')+'>'+t+'</option>').join('')+'</select></label>'
   const update=async()=>{await home.save(skin);if(area.isConnected)style()}
   for(const input of area.querySelectorAll('[data-level]')){
     input.oninput=()=>{
       const key=input.dataset.level
       skin[key]=['opacity','glass'].includes(key)?100-Number(input.value):Number(input.value)
       input.previousElementSibling.textContent=input.value+(key==='blur'?'px':'%')
       home.apply(skin)
     }
     input.onchange=()=>home.save(skin).catch(e=>toast(e.message))
   }
   for(const b of area.querySelectorAll('[data-edit]'))bind(b,()=>{selected=b.dataset.edit;style()})
   bind('#saveApp',async()=>{skin.names[id]=$('#appName').value.trim()||item.name;await update()})
   bind('#iconPick',()=>area.querySelector('[type=file]').click())
   area.querySelector('[type=file]').onchange=async e=>{
     try{
       const file=e.target.files?.[0]
       if(!file)return
       skin.icons[id]=await thumbnail(file)
       await update()
     }catch(err){toast(err.message)}finally{e.target.value=''}
   }
   bind('#clearIcon',async()=>{delete skin.icons[id];delete skin.names[id];await update()})
   for(const [btn,offset] of [['prevIcon',-1],['nextIcon',1]]){
     const i=all.indexOf(item),grid=all.filter(a=>!skin.dock.includes(a.id))
     const pos=grid.indexOf(item)
     $('#'+btn).disabled=slot<0&&!grid[pos+offset]
     bind('#'+btn,async()=>{
       if(slot>=0){
         const target=(slot+offset+4)%4
         skin.dock[slot]=skin.dock[target];skin.dock[target]=id
       }else{
         const other=grid[pos+offset]
         if(!other)return
         const dest=all.indexOf(other)
         all[dest]=item;all[i]=other;skin.order=all.map(a=>a.id)
       }
       await update()
     })
   }
   bind('#hideIcon',async()=>{
     skin.hidden=hidden?skin.hidden.filter(a=>a!==id):[...skin.hidden,id]
     if(!hidden&&slot>=0)skin.dock[slot]=null
     await update()
   })
   $('#slot').onchange=async e=>{
     const next=Number(e.target.value)
     if(slot>=0)skin.dock[slot]=next>=0?skin.dock[next]:null
     if(next>=0){skin.dock[next]=id;skin.hidden=skin.hidden.filter(i=>i!==id)}
     await update().catch(e=>toast(e.message))
   }
   bind('#resetSkin',async()=>{
     await home.save(defaults())
     await life.setTheme({reset:true})
     style();toast('已恢复默认桌面')
   })
   drawIcons()
 }
 async function store(key){
   const list=await api('catalog')
   if(!current(key))return
   const rank=a=>['study','arcade'].includes(a.id)?-1:Number(a.installed)
   const cards=list.filter(i=>!i.system).sort((a,b)=>rank(a)-rank(b))
   scene('应用商店','<section class="store"><div class="shopHero">'+icon('shopping-bag')+'<div><b>口袋手机 · '+phoneVersion+'</b><small>卸载保留数据，可随时装回</small></div></div>'+
    '<button id="customApp">'+icon('plus')+' 添加自定义应用</button><form id="addWeb" hidden><input name="name" required maxlength="16" placeholder="应用名称"><input type="url" required name="url" placeholder="公开网页 https://…">'+
    '<div class="row"><select name="icon" aria-label="图标"><option value="globe-2">地球</option><option value="heart">爱心</option><option value="compass">指南针</option><option value="smile">笑脸</option><option value="sparkles">星光</option></select><button type="button" id="webIcon">选图</button>'+fileInput+'<button class="primary">添加</button></div></form>'+
    '<div class="row"><b>功能中心</b><small>已安装 '+cards.filter(a=>a.installed).length+' 个</small></div>'+
    cards.map(a=>'<div class="shopItem">'+tile(a,home.skin(),ui)+'<div><b>'+esc(a.name)+'</b><small>'+(a.id==='study'?'便签、记忆与专注':a.id==='arcade'?'五子棋和四子棋':a.web?'自定义网页':a.plugin?'扩展应用':a.installed?'已安装':'内置应用')+'</small></div><button data-install="'+a.id+'" class="'+(a.installed?'':'primary')+'">'+(a.installed?'卸载':'安装')+'</button></div>').join('')+'</section>')
   const form=$('#addWeb')
   bind('#customApp',()=>{form.hidden=!form.hidden;if(!form.hidden)form.elements.name.focus()})
   bind('#webIcon',()=>form.querySelector('[type=file]').click())
   form.onsubmit=async e=>{
     e.preventDefault()
     const button=form.querySelector('button.primary')
     button.disabled=true
     try{
       const app=Object.fromEntries(new FormData(form))
       const f=form.querySelector('[type=file]').files[0]
       if(f)app.image=await thumbnail(f)
       await api('catalog',{op:'add',app})
       await home.load()
       await openTab('home');toast('已添加到桌面')
     }catch{toast('请检查名称、图片和公开网址')}finally{button.disabled=false}
   }
   for(const a of cards)bind('[data-install="'+a.id+'"]',async()=>{
     await api('catalog',{op:'install',id:a.id,on:!a.installed})
     await store(key)
     toast(a.name+(a.installed?' 已卸载，数据已保留':' 已安装'))
   })
 }
 return {style,store}
}
