export async function interestsView(ui,back){
 const {api,scene,esc,bind,$,toast,view}=ui
 const labels={music:'曲风与歌手',video:'视频主题',game:'棋类'}
 async function render(arg={op:'list'}){
   const {items,hidden}=await api('interests',arg)
   if(!$('#interests,#taste'))return
   const groups=Object.entries(labels).map(([kind,name])=>{
     const parts=items.map((i,n)=>i.kind===kind?'<button type="button" data-remove="'+n+'" title="移除兴趣">'+(i.pinned?'★ ':'')+esc(i.label)+' ×</button>':'').join('')
     return '<section><b>'+name+'</b><div class="chips">'+(parts||'<small>还在慢慢了解中</small>')+'</div></section>'
   }).join('')
   scene('她的兴趣','<div id="taste" class="visits"><div class="visitHero"><div><b>偏爱的事物</b><small>★ 主人引导 · 轻点标签移除</small></div></div>'+
     (hidden?'<p>录屏保护中，已暂停学习与展示。</p>':groups+
     '<form id="guideTaste"><div class="row"><select aria-label="兴趣类型">'+Object.entries(labels).map(([id,name])=>'<option value="'+id+'">'+name+'</option>').join('')+'</select>'+
     '<input placeholder="如 钢琴、萌宠" maxlength="18" required><button class="primary">引导</button></div></form>'+
     '<div class="chips">'+['钢琴','轻音乐','风景','萌宠','五子棋','四子棋'].map((l,i)=>'<button data-choice="'+i+'">'+l+'</button>').join('')+'</div>')+
     '<small>只在本机保存标签。选片与找新歌时会把偏好词用于公开搜索，不提交私聊或本地文件名。</small>'+
     '<div class="row"><button id="tasteBack">返回设置</button><button id="clearTaste">清空偏好</button></div></div>')
   for(const b of view.querySelectorAll('[data-remove]'))bind(b,()=>{
     const {kind,label}=items[b.dataset.remove]
     return render({op:'remove',kind,label})
   })
   for(const b of view.querySelectorAll('[data-choice]'))bind(b,()=>render({op:'pin',kind:['music','video','game'][Math.floor(b.dataset.choice/2)],label:b.textContent}))
   bind('#tasteBack',back)
   bind('#clearTaste',e=>{
     if(e.currentTarget.textContent==='确认清空')return render({op:'clear'})
     e.currentTarget.textContent='确认清空'
   })
   const form=$('#guideTaste')
   if(form)form.onsubmit=e=>{
     e.preventDefault()
     void render({op:'pin',kind:form.querySelector('select').value,label:form.querySelector('input').value.trim()})
       .catch(()=>toast('请写简短的公开兴趣词，棋类可填五子棋或四子棋'))
   }
 }
 return render()
}
