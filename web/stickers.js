const moods=['未知','开心','可爱','撒娇','摸鱼','生气','疑惑','傲娇','伤心','得意','吃瓜']
const title=i=>i.label||i.tag||i.summary||'未命名'
async function loadImage(img,file,api){
 try{
   const data=await api('sticker-picture',{file})
   if(img.isConnected&&/^data:image\/(png|jpeg|gif|webp);base64,/.test(data))img.src=data
 }catch{if(img.isConnected)img.alt='暂不可用'}
}
export function stickerView({$,api,screen,view,esc,icon,drawIcons,scene,bind,toast,current,highlight}){
 let mood='全部',q='',observer
 function disconnect(){observer?.disconnect();observer=undefined}
 function thumbnails(base){
   const load=img=>void loadImage(img,img.dataset.file,api)
   if(window.IntersectionObserver)observer=new IntersectionObserver(entries=>{
     for(const e of entries)if(e.isIntersecting&&e.target.isConnected){
       observer?.unobserve(e.target);load(e.target)
     }
   },{root:view,rootMargin:'60px'})
   for(const img of base.querySelectorAll('img'))observer?observer.observe(img):load(img)
 }
 async function open(key,picks){
   let {rev,items}=await api('stickers')
   if(!current(key))return
   if(!items.length){
     scene('表情包库','<div class="emptyStickers">'+icon('smile')+'<h3>还没有表情</h3><p>有本地图库就能独立整理。请在数据目录放好 sticker-index.json 和对应的 emoji 图片，或使用 QQ 插件收藏第一张。</p></div>')
     return
   }
   const selected=new Set()
   const groups=[...new Set([...moods,...items.map(i=>i.emotion)])]
   if(picks){mood='全部';q=''}
   let multi=false,rows=[],saving=false
   scene('表情包库','<div class="stickerHead"><div class="row"><div class="searchBar">'+icon('search')+
    '<input id="stickerQ" type="search" maxlength="40" autocomplete="off" placeholder="搜别名、标签或用途" aria-label="搜索表情" value="'+esc(q)+'"></div>'+
    '<button id="multi">多选</button></div><div class="moodStrip"></div><div class="stickerCount" aria-live="polite"></div></div><div class="stickerGrid"></div>'+
    '<div class="fastMoods" hidden role="group" aria-label="点击情绪立即保存">'+moods.slice(1).map(m=>'<button data-fast="'+m+'">'+m+'</button>').join('')+'</div>')
   const grid=$('.stickerGrid'),bar=$('.stickerCount'),strip=$('.moodStrip'),query=$('#stickerQ')
   const files=()=>[...selected]
   const selection=()=>files().map(f=>items.find(i=>i.file===f))
   const fast=$('.fastMoods'),head=$('.stickerHead')
   for(const b of fast.children)bind('[data-fast="'+b.dataset.fast+'"]',async()=>{
     if(saving||!selected.size||mood!=='未知'||!multi)return
     saving=head.inert=grid.inert=fast.inert=true
     const emotion=b.dataset.fast
     try{
       const saved=await api('sticker-edit',{rev,files:files(),patch:{emotion}})
       if(!current(key))return
       rev=saved.rev
       for(const item of selection())item.emotion=emotion
       for(const tile of Array.from(grid.children))if(selected.has(tile.dataset.file))tile.remove()
       rows=rows.filter(i=>!selected.has(i.file))
       selected.clear()
       if(!rows.length){
         grid.innerHTML='<p class="muted">'+(q?'本次筛选已标完':'全部标好啦')+'</p>'
         multi=false
       }
       update()
     }finally{saving=head.inert=grid.inert=fast.inert=false}
   })
   const reload=async msg=>{
     if(!current(key))return
     await open(key)
     if(current(key))toast(msg)
   }
   function sheet(content){
     const pane=view.ownerDocument.createElement('div')
     pane.className='curtain'
     pane.innerHTML='<section role="dialog" aria-modal="true" aria-labelledby="sheetTitle" class="risk '+(content.includes('id="alias"')?'stickerSheet':'')+'">'+content+'</section>'
     const previous=view.getRootNode().activeElement
     const behind=Array.from(screen.children).filter(el=>!el.inert)
     for(const el of behind)el.inert=true
     screen.append(pane);drawIcons()
     const close=()=>{
       pane.remove()
       for(const el of behind)el.inert=false
       if(previous?.isConnected)previous.focus?.({preventScroll:true})
     }
     const cancel=()=>{
       if(pane.dataset.busy)return
       if(pane.querySelector('#confirmDelete'))void api('sticker-cancel').catch(()=>{})
       close()
     }
     pane.onkeydown=e=>{if(e.key==='Escape')cancel()}
     bind('#cancelSheet',cancel)
     $('#cancelSheet').focus({preventScroll:true})
     return async(op,arg)=>{
       if(pane.dataset.busy)return
       pane.dataset.busy='1'
       try{
         const {changed}=await api(op,arg)
         close()
         await reload((op==='sticker-edit'?'已整理 ':'已删除 ')+changed+' 张表情')
       }catch(e){
         delete pane.dataset.busy
         pane.querySelector('.sheetError').textContent=e.message+'，请返回后刷新图库。'
       }
     }
   }
   const previews=chosen=>'<div class="miniPrints">'+chosen.slice(0,4).map(i=>'<img alt="'+esc(title(i))+'" data-file="'+esc(i.file)+'">').join('')+
     (chosen.length>4?'<small>+'+(chosen.length-4)+'</small>':'')+'</div>'
   function fillPreviews(){
     for(const img of screen.querySelectorAll('.miniPrints img')){
       const original=Array.from(grid.querySelectorAll('img')).find(el=>el.dataset.file===img.dataset.file)
       if(original?.src)img.src=original.src
       else void loadImage(img,img.dataset.file,api)
     }
   }
   async function remove(chosen){
     const plan=await api('sticker-prepare',{rev,files:chosen.map(i=>i.file)})
     if(!current(key)||$('.curtain'))return
     const commit=sheet('<div class="hazard">'+icon('trash-2')+'</div><h3 id="sheetTitle">删除这 '+plan.count+' 张表情？</h3>'+
       previews(chosen)+'<p id="riskText">将永久删除本机原图和对应的索引记录。QQ 将无法再用这些文件发图，操作无法撤销。</p>'+
       '<p role="alert" class="sheetError"></p><div class="docButtons"><button id="cancelSheet">取消</button><button id="confirmDelete" class="danger">确认删除 '+plan.count+' 张</button></div>')
     fillPreviews()
     bind('#confirmDelete',()=>commit('sticker-delete',{token:plan.token,confirm:true}))
   }
   function editor(chosen){
     const one=chosen.length===1?chosen[0]:null
     let choice=one?.emotion
     const commit=sheet('<div class="row"><h3 id="sheetTitle">'+(one?'编辑表情':'整理 '+chosen.length+' 张表情')+'</h3><button class="bare" id="cancelSheet">取消</button></div>'+
       previews(chosen)+'<div class="choiceGrid">'+groups.map(g=>'<button data-choice="'+esc(g)+'" aria-pressed="'+(choice===g)+'">'+esc(g)+'</button>').join('')+'</div>'+
       '<label>短别名<input id="alias" maxlength="16" placeholder="'+(one?'例如，抱抱':'填入后自动编号，如抱抱1、抱抱2')+'" value="'+esc(one?.label)+'"></label>'+
       '<label>短标签<input id="stickerTag" maxlength="24" placeholder="例如，贴贴" value="'+esc(one?.tag)+'"></label>'+
       '<small class="muted">未修改的项目保持原样，原文件名不变。</small><p role="alert" class="sheetError"></p>'+
       '<div class="docButtons"><button id="discardStickers">'+icon('trash-2')+' 删除</button><button id="saveStickers" class="primary">'+icon('check')+' 保存</button></div>')
     fillPreviews()
     for(const b of screen.querySelectorAll('[data-choice]'))b.onclick=()=>{
       choice=b.dataset.choice===choice&&!one?undefined:b.dataset.choice
       for(const el of b.parentElement.children)el.setAttribute('aria-pressed',String(el.dataset.choice===choice))
     }
     bind('#discardStickers',()=>{$('#cancelSheet').click();return remove(chosen)})
     bind('#saveStickers',()=>{
       const patch={}
       for(const [k,v] of Object.entries({label:$('#alias').value.trim(),tag:$('#stickerTag').value.trim(),emotion:choice}))
         if(v&&v!==one?.[k])patch[k]=v
       if(!Object.keys(patch).length){$('.sheetError').textContent='请先选择情绪或填写别名、标签。';return}
       return commit('sticker-edit',{rev,files:chosen.map(i=>i.file),patch})
     })
   }
   function update(){
     const count=selected.size
     $('#multi').textContent=multi?'完成':'多选'
     head.classList.toggle('selecting',multi)
     const remaining=items.filter(i=>i.emotion==='未知').length
     const quick=multi&&mood==='未知'&&!picks
     fast.hidden=!quick||!count
     for(const el of grid.children)if(el.dataset.file)el.setAttribute('aria-pressed',String(selected.has(el.dataset.file)))
     if(!multi){
       bar.innerHTML='<strong>'+(picks?'正在挑表情包':esc(mood))+' · '+rows.length+' 张</strong>'+
         (picks?'<button class="bare" id="allStickers">查看全部</button>':'<button id="unsorted" '+(!remaining?'disabled':'')+'>待分类 '+remaining+'</button>')
       bind('#unsorted',()=>{
         q=query.value='';mood='未知';multi=true;strip.scrollLeft=0;render()
       })
       bind('#allStickers',()=>{picks=undefined;render()})
       return
     }
     bar.innerHTML='<strong>'+(quick?'待分类 '+remaining+' · ':'')+'已选 '+count+'</strong><button id="selectAll">'+(rows.length&&count===rows.length?'清空':'全选')+'</button>'+
       '<button id="editStickers" class="primary" '+(!count?'disabled':'')+'>整理</button><button id="removeStickers" '+(!count?'disabled':'')+'>删除</button>'
     bind('#selectAll',()=>{
       if(count===rows.length)selected.clear()
       else for(const i of rows.slice(0,100))selected.add(i.file)
       if(rows.length>100)toast('一次最多选择 100 张')
       update()
     })
     bind('#editStickers',()=>editor(selection()))
     bind('#removeStickers',()=>remove(selection()))
   }
   function render(){
     disconnect();selected.clear()
     const word=q.trim().toLowerCase()
     rows=items.filter(i=>(mood==='全部'||mood===i.emotion)&&[i.emotion,i.tag,i.label,i.summary,i.usage].some(v=>v?.toLowerCase().includes(word)))
     if(picks)rows=picks.map(f=>items.find(i=>i.file===f)).filter(Boolean)
     for(const b of strip.children)b.setAttribute('aria-pressed',String(!picks&&b.dataset.mood===mood))
     grid.innerHTML=rows.map(i=>'<button class="stickerTile" data-file="'+esc(i.file)+'" aria-label="'+esc(title(i)+'，'+i.emotion)+'">'+
       '<span><img loading="lazy" decoding="async" alt="" data-file="'+esc(i.file)+'"></span><strong>'+esc(title(i))+'</strong>'+
       '<small class="'+(i.emotion==='未知'?'unsorted':'')+'">'+esc(i.emotion==='未知'?'待分类':i.emotion)+'</small></button>').join('')||
       '<p class="muted">没找到，换个词或情绪试试。</p>'
     for(const b of grid.querySelectorAll('button'))b.onclick=()=>{
       if(!multi)return editor([rows.find(i=>i.file===b.dataset.file)])
       if(selected.has(b.dataset.file))selected.delete(b.dataset.file)
       else if(selected.size<100)selected.add(b.dataset.file)
       else toast('一次最多选择 100 张')
       update()
     }
     view.scrollTop=0;update();thumbnails(grid)
     if(picks)highlight('正在挑表情包',rows.length?'.stickerTile':'#stickerQ')
   }
   strip.innerHTML=['全部',...groups].map(m=>'<button data-mood="'+esc(m)+'">'+esc(m)+'</button>').join('')
   for(const b of strip.children)b.onclick=()=>{
     mood=b.dataset.mood;picks=undefined;render()
     b.scrollIntoView?.({block:'nearest',inline:'nearest'})
   }
   query.oninput=()=>{q=query.value;picks=undefined;render()}
   $('#multi').onclick=()=>{multi=!multi;selected.clear();update()}
   render()
 }
 return {open,disconnect}
}

export function qqView({$,api,screen,drawIcons,icon,reduced,highlight,animate}){
 let clear,typing
 function hide(){clearTimeout(clear);clearTimeout(typing);$('#qqStage')?.remove()}
 return show=>{
   const stage=$('#qqStage')
   if(!show||show.until<=Date.now())return hide()
   const heading=show.label||(show.target&&show.target!=='QQ'?'QQ '+show.target:'QQ 消息')
   if(stage?.dataset.at===String(show.at)&&stage.dataset.text===(show.text??'')&&stage.dataset.sticker===(show.sticker??'')){
     stage.querySelector('.conversation strong').textContent=heading
     stage.querySelector('.qqPhase').textContent=show.done?'动作结束':show.kind
     return
   }
   hide()
   const el=screen.ownerDocument.createElement('section')
   el.id='qqStage';el.dataset.at=show.at;el.dataset.text=show.text??'';el.dataset.sticker=show.sticker??''
   el.innerHTML='<header><button class="bare" aria-label="收起消息演出">'+icon('chevron-left')+'</button><b>消息</b><small>QQ 演出</small></header>'+
    '<div class="conversation"><div class="qqBadge">'+icon('message-circle')+'</div><div><strong></strong><small>仅在本机短暂显示</small></div><span class="qqPhase"></span></div>'+
    '<div class="chatBody"><time></time><div class="utterance"><div class="chatStack"><p class="qqBubble"></p></div><b class="starFace">✦</b></div></div>'+
    '<div class="composer">'+icon('smile')+'<span></span><b>'+icon('sparkles')+'</b></div>'
   screen.append(el);drawIcons()
   el.querySelector('button').onclick=()=>{hide();void api('qq-dismiss').catch(()=>{})}
   el.querySelector('.conversation strong').textContent=heading
   el.querySelector('.qqPhase').textContent=show.done?'动作结束':show.kind
   el.querySelector('time').textContent=new Date(show.at).toTimeString().slice(0,5)
   el.querySelector('.composer span').textContent=show.sticker?'选中一张表情':show.kind
   const bubble=el.querySelector('.qqBubble')
   const chars=Array.from(show.text||(show.sticker?'':show.kind))
   if(!chars.length)bubble.remove()
   const type=()=>{
     if(!el.isConnected)return
     bubble.textContent+=chars.shift()??''
     if(chars.length)typing=setTimeout(type,58)
     else bubble.classList.remove('typing')
   }
   if(reduced())bubble.textContent=chars.join('')
   else{bubble.classList.add('typing');type()}
   if(show.sticker){
     const card=el.ownerDocument.createElement('div')
     card.className='qqSticker'
     card.innerHTML='<img alt="表情包">'
     el.querySelector('.chatStack').append(card)
     const img=card.querySelector('img')
     img.onload=()=>{
       if(!card.isConnected)return
       highlight('选中表情包','.qqSticker')
       animate(img,[{transform:'scale(.93,1.06)'},{transform:'scale(1.09,.92)'},{transform:'none'}],280)
     }
     void loadImage(img,show.sticker,api)
   }
   animate(el,[{opacity:.6,transform:'translateX(18px)'},{opacity:1,transform:'none'}])
   clear=setTimeout(hide,Math.max(0,show.until-Date.now()))
 }
}
