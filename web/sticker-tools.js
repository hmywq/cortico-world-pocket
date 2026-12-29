import {loadImage} from './sticker-image.js'

export function stickerBar(ui,{moods,policy,choose,reload}){
 const {$,api,icon,bind,drawIcons,toast,esc}=ui
 const bar=$('.stickerBar')
 if(!bar||!moods?.length)return
 const tags=moods.map(m=>'<button type="button" data-category="'+esc(m)+'">'+esc(m)+'</button>').join('')
 bar.innerHTML='<div class="stickerActions"><button id="allMoods">'+icon('layout-grid')+' '+moods.length+' 分类</button>'+
    '<button id="batchPick">'+icon('upload')+' 批量导入</button><button id="sendRules">'+icon('sliders-horizontal')+' 发图</button></div>'+
    '<div class="categoryTiles" hidden>'+tags+'</div><input hidden type="file" multiple accept=".zip,.png,.jpg,.jpeg,.gif,.webp" id="batchInput">'+
    '<form id="policy" hidden><label>发图策略<select name="mode"><option value="free">自由发图</option><option value="prob">按概率发图</option><option value="off">关闭自动</option></select></label>'+
    '<label>概率 %<input type="number" required name="chance" min="0" max="100"></label><label>冷却秒数<input type="number" required name="cooldown" min="10" max="3600"></label>'+
    '<button class="primary">保存</button><small>概率用于桌宠选图，手动发图与桌面斗图共用冷却。</small></form>'+
    '<div class="batchPlan" hidden><b></b><select aria-label="导入分类"><option value="未知">跟随文件夹，其他待分类</option>'+
    moods.map(m=>'<option>'+esc(m)+'</option>').join('')+'</select><small>只新增图片，重复项跳过。每张最多 4 MiB，整批最多 100 张、32 MiB。</small>'+
    '<div class="row"><button id="batchCancel">取消</button><button id="batchSave" class="primary">确认导入</button></div></div>'+
    '<small role="status" id="policyStatus"></small>'
 drawIcons()
 const form=$('#policy'),input=$('#batchInput'),plan=$('.batchPlan'),grid=$('.categoryTiles'),status=$('#policyStatus')
 let countdown
 function show(p){
   clearTimeout(countdown)
   const name=p.mode==='prob'?'按概率 '+p.chance+'%':p.mode==='off'?'自动已关':'自由发图'
   form.elements.mode.value=p.mode;form.elements.chance.value=p.chance;form.elements.cooldown.value=p.cooldown
   const until=Date.now()+p.remaining*1000
   const paint=()=>{
     if(!status.isConnected||!bar.contains(status))return
     const left=Math.max(0,Math.ceil((until-Date.now())/1000))
     status.textContent=name+' · 冷却 '+p.cooldown+' 秒'+(left?' · 还需 '+left+' 秒':'')
     if(left)countdown=setTimeout(paint,1000)
   }
   paint()
 }
 if(policy)show(policy)
 bind('#allMoods',()=>{grid.hidden=!grid.hidden})
 for(const el of grid.children)el.onclick=()=>{grid.hidden=true;choose(el.dataset.category)}
 bind('#sendRules',async()=>{
   form.hidden=!form.hidden
   if(!form.hidden)show(await api('sticker-policy'))
 })
 form.onsubmit=async e=>{
   e.preventDefault()
   const fields=form.elements
   const value={mode:fields.mode.value,chance:Number(fields.chance.value),cooldown:Number(fields.cooldown.value)}
   try{show(await api('sticker-policy',{value}));toast('发图设置已保存')}
   catch{toast('概率需在 0 到 100 之间，冷却为 10 到 3600 秒')}
 }
 bind('#batchPick',()=>input.click())
 input.onchange=()=>{
   const files=[...input.files]
   if(!files.length)return
   plan.hidden=false
   plan.querySelector('b').textContent='导入 '+files.length+' 个文件到本机图库'
   if(files.length>100||files.some(f=>!/\.zip$/i.test(f.name)&&f.size>4194304)||files.reduce((n,f)=>n+f.size,0)>33554432){
     plan.hidden=true;input.value='';toast('每图最多 4 MiB，每批最多 100 张、32 MiB')
   }
 }
 bind('#batchCancel',()=>{plan.hidden=true;input.value=''})
 bind('#batchSave',async()=>{
   const files=[...input.files]
   if(!files.length)return
   bar.inert=true
   let token
   const call=a=>api('sticker-import',a)
   try{
     const started=await call({op:'begin',emotion:plan.querySelector('select').value,files:files.map(({name,size})=>({name,size}))})
     token=started.token
     for(const [index,f] of files.entries()){
       plan.querySelector('b').textContent='正在核对 '+(index+1)+' / '+files.length
       for(let offset=0;offset<f.size;offset+=262144){
         if(!plan.isConnected)throw Error()
         const bytes=await new Promise((resolve,reject)=>{
           const reader=new FileReader()
           reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject
           reader.readAsDataURL(f.slice(offset,offset+262144))
         })
         await call({op:'chunk',token,index,offset,bytes})
       }
     }
     if(!plan.isConnected)throw Error()
     const {added,skipped}=await call({op:'commit',token,confirm:true})
     await reload('已导入 '+added+' 张，跳过重复 '+skipped+' 张')
   }catch{
     if(token)await call({op:'cancel',token}).catch(()=>{})
     if(bar.isConnected)toast('导入失败，请核对 ZIP 路径、图片格式、大小和目录权限')
   }finally{bar.inert=false}
 })
}

export function duel(ui,file){
 const {$,api,screen,animate}=ui
 $('.duelCard')?.remove()
 const el=screen.ownerDocument.createElement('button')
 el.className='duelCard';el.innerHTML='<img alt="桌面斗图"><span>点一下收起</span>'
 screen.append(el)
 void loadImage(el.firstChild,file,api)
 animate(el,[{opacity:0,transform:'scale(.95)'},{opacity:1,transform:'none'}],170)
 const timer=setTimeout(()=>el.remove(),5500)
 el.onclick=()=>{clearTimeout(timer);el.remove()}
}
