const modes={order:'顺序播放',loop:'列表循环',one:'单曲循环',shuffle:'随机播放'}
const origin=t=>t.bvid.startsWith('ne:')?'网易云':t.bvid.startsWith('local:')?'本地':'B 站'
export function songbook({$,api,esc,icon,bind,toast,drawIcons},control){
 let selected='',source='favorites',adding,last=''
 function render(song){
   if(!$('#songs'))return
   const lists=song.playlists||[],selectedList=lists.find(x=>x.name===selected)
   const items=source==='playlist'?selectedList?.items||[]:song[source]||[]
   $('#musicHint').textContent=song.hint||''
   $('#order').value=song.mode||'order'
   const signature=JSON.stringify([selected,source,adding?.bvid,lists.map(l=>l.name),items,song.track?.bvid,song.favorites.map(t=>t.bvid)])
   if(signature===last&&$('#songs').firstChild)return
   last=signature
   const tab=(id,text,on)=>'<button type="button" data-shelf="'+id+'" aria-pressed="'+on+'">'+esc(text)+'</button>'
   $('#musicShelves').innerHTML=tab('results','搜索结果',source==='results')+tab('favorites','我喜欢',source==='favorites')+
     tab('local','本地',source==='local')+lists.map((l,i)=>tab(i,l.name,source==='playlist'&&selected===l.name)).join('')
   for(const el of $('#musicShelves').querySelectorAll('button'))bind(el,()=>{
     const key=el.dataset.shelf
     selected=lists[key]?.name||'';source=selected?'playlist':key;adding=null;render(song)
   })
   $('#playShelf').hidden=!['favorites','playlist','local'].includes(source)||!items.length
   const holder=$('#pickList')
   holder.hidden=!adding
   holder.innerHTML=adding?'<strong>收进歌单 · '+esc(adding.title)+'</strong><div class="chips">'+
     lists.map((p,i)=>'<button data-add="'+i+'">'+esc(p.name)+'</button>').join('')+'</div><small>也可以点「新建歌单」</small>':''
   for(const b of holder.querySelectorAll('[data-add]'))bind(b,()=>add(lists[b.dataset.add].name))
   $('#songs').innerHTML=items.map((t,i)=>'<div class="songRow"><button data-song="'+i+'"><span>'+(song.track?.bvid===t.bvid?'♫':String(i+1).padStart(2,'0'))+
     '</span><div><b>'+esc(t.title)+'</b><small>'+origin(t)+(t.restricted?' · 受限':'')+' · '+esc(t.author)+' '+esc(t.duration)+'</small></div></button>'+
     (origin(t)==='网易云'?'<button data-official="'+i+'" aria-label="网易云原站">原站</button>':'')+
     '<button data-like="'+i+'" aria-label="切换喜欢" aria-pressed="'+song.favorites.some(f=>f.bvid===t.bvid)+'">'+icon('heart')+'</button>'+
     (source==='playlist'?'<button data-minus="'+i+'" aria-label="移出歌单">'+icon('minus')+'</button>':'<button data-plus="'+i+'" aria-label="加入歌单">'+icon('plus')+'</button>')+'</div>').join('')||
      '<div class="emptyStickers"><p>'+({favorites:'还没有喜欢的歌。搜到歌后点爱心收藏。',local:'本地曲库暂无音频。',playlist:'歌单还是空的。搜到歌后点 ＋ 加入。',results:'暂无搜索结果。'})[source]+'</p>'+
      '<button id="emptySong">'+(source==='local'?'导入音频':'去搜歌')+'</button></div>'
   bind('#emptySong',()=>source==='local'?$('#audioFile').click():$('#musicSearch input').focus())
   items.forEach((t,i)=>{
     const bvid=t.bvid
     bind('[data-song="'+i+'"]',()=>control({op:'play',from:source,bvid,...(source==='playlist'?{list:selected}:{})}))
     bind('[data-like="'+i+'"]',()=>control({op:'favorite',bvid}))
     bind('[data-plus="'+i+'"]',()=>{adding=adding===t?null:t;render(song);holder.scrollIntoView?.({block:'nearest'})})
     bind('[data-minus="'+i+'"]',()=>control({op:'remove',list:selected,bvid}))
     bind('[data-official="'+i+'"]',async()=>{
       const d=await api('music',{op:'official',bvid})
       if(!d.native)toast('请用 Windows 手机打开网易云原站')
     })
   })
   drawIcons()
 }
 async function add(name){
   const bvid=adding.bvid
   await control({op:'add',list:name,bvid})
   adding=null;selected=name;source='playlist';await control({op:'list'});toast('已收进「'+name+'」')
 }
 function init(data){
   source=data.results.length||data.query?'results':'favorites'
   $('#musicSource').value=data.searchSource||'auto'
   adding=null;last=''
   $('#order').onchange=e=>control({op:'mode',mode:e.target.value}).catch(e=>toast(e.message))
   bind('#playShelf',()=>control({op:'playlist',...(source==='playlist'?{list:selected}:source==='local'?{from:'local'}:{})}))
   bind('#makeList',()=>{$('#newList').hidden=!$('#newList').hidden;if(!$('#newList').hidden)$('#listName').focus()})
   $('#newList').onsubmit=async e=>{
     e.preventDefault()
     const name=$('#listName').value.trim()
     if(!name)return
     try{
       await control({op:'create',name})
       $('#listName').value='';$('#newList').hidden=true
       if(adding)await add(name)
       else{selected=name;source='playlist';await control({op:'list'})}
     }catch{toast('名称重复或歌单已满')}
   }
   bind('#audioImport',()=>$('#audioFile').click())
   $('#audioFile').onchange=async e=>{
     try{
       for(const file of e.target.files){
         const {url}=await api('music',{op:'import',name:file.name,size:file.size})
         const r=await fetch(url,{method:'POST',body:file,credentials:'omit',referrerPolicy:'no-referrer'})
         if(!r.ok)throw Error()
       }
       source='local';await control({op:'refresh'})
     }catch{toast('请选择 200 MiB 内的本地音频')}finally{e.target.value=''}
   }
   $('#musicSearch').onsubmit=async e=>{
     e.preventDefault()
     const form=e.currentTarget,b=form.querySelector('button')
     b.disabled=true;b.textContent='搜索中'
     try{source='results';adding=null;await control({op:'search',q:form.querySelector('input').value,source:$('#musicSource').value})}
     catch{toast('暂时没有取得结果，可换来源或听本地音乐')}
     finally{b.disabled=false;b.textContent='搜歌'}
   }
   render(data)
 }
 const html=q=>'<form id="musicSearch"><div class="row"><select id="musicSource" aria-label="搜索来源"><option value="auto">智能</option><option value="netease">网易云</option><option value="bili">B 站音乐</option><option value="local">本地</option></select><input required maxlength="80" placeholder="歌名或歌手" aria-label="搜歌" value="'+esc(q)+'"><button class="primary">搜歌</button></div></form>'+
   '<section id="now" class="glass"></section><small id="musicHint" role="status"></small>'+
   '<div class="row songTools"><select id="order" aria-label="播放模式">'+Object.entries(modes).map(([k,n])=>'<option value="'+k+'">'+n+'</option>').join('')+
   '</select><button id="makeList">新建歌单</button><button id="audioImport">导入音频</button><input id="audioFile" multiple type="file" hidden accept=".mp3,.m4a,.wav,.flac,.ogg"></div>'+
   '<form id="newList" hidden><div class="row"><input id="listName" maxlength="24" placeholder="歌单名称" required><button class="primary">创建</button></div></form>'+
   '<section id="pickList" class="glass" hidden></section><div id="musicShelves" class="chips"></div><button id="playShelf">播放歌单</button><div id="songs"></div>'
 function select(e){
   if(e.search){
     source='results'
     if($('#musicSource'))$('#musicSource').value=e.searchSource||'auto'
   }else if(e.list){selected=e.list;source='playlist'}
 }
 return {html,init,render,select}
}
