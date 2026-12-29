export function notesView(ui,editPin,date){
 const {$,api,bind,icon,esc,current,scene,tool,toast,openTab,life,companion}=ui
 let query='',archived=false,offset=0
function noteRow(n){return '<button id="n'+n.id+'" class="entry">'+(n.pinned?'<span class="pinmark">'+icon('pin')+'</span>':'')+'<strong>'+esc(n.text.slice(0,50))+'</strong><small>'+date(n.updated)+' · '+esc(n.category)+' '+esc(n.tags.map(t=>'#'+t).join(' '))+'</small></button>'}
async function notePage(key){
 const d=await api('notes',{q:query,archived,offset})
 if(!current(key))return
 ui.revision(d.rev)
 scene('轻量便签','<small class="boundary">随手记 · 不写入长期记忆</small><form id="find"><div class="row"><input name="q" aria-label="搜索便签" placeholder="搜索便签…" value="'+esc(query)+'"><button>查找</button><button id="add" class="primary" type="button">'+icon('plus')+' 新建</button></div></form>'+
 '<div class="tools"><button id="latest" class="'+(!archived?'active':'')+'">时间线</button><button id="archived" class="'+(archived?'active':'')+'">已归档</button><button id="organize">'+icon('archive')+'一键整理</button>'+(d.undo?'<button id="undo">撤销</button>':'')+'</div>'+
 (d.items.map(noteRow).join('')||'<p class="card muted">这里暂时没有便签。</p>')+
 '<div class="tools">'+(offset?'<button id="prev">上一页</button>':'')+(d.items.length===50?'<button id="next">下一页</button>':'')+'<button id="md">导出 Markdown</button><button id="jsonFile">JSON</button></div>')
 companion.study('notes')
 $('#find').onsubmit=e=>{e.preventDefault();query=e.target.elements.q.value;offset=0;void openTab('notes').catch(e=>toast(e.message))}
 bind('#latest',()=>{archived=false;offset=0;return openTab('notes')})
 bind('#archived',()=>{archived=true;offset=0;return openTab('notes')})
 bind('#prev',()=>{offset-=50;return openTab('notes')})
 bind('#next',()=>{offset+=50;return openTab('notes')})
 for(const n of d.items)bind('#n'+n.id,()=>editor(n))
 bind('#add',()=>editor())
 bind('#organize',async()=>{
   const plan=await api('preview')
   if(!plan.items.length)return toast('没有可整理的便签')
   const labels=Object.groupBy(plan.items,i=>i.category)
   scene('整理预览','<p class="card">将归档全部 '+plan.items.length+' 条未置顶便签。已有分类保留，未分类的按关键词归类。可撤销最近一次整理。</p>'+
    Object.entries(labels).map(([name,items])=>'<p class="card">'+esc(name)+' · '+items.length+' 条</p>').join('')+
    '<div class="tools"><button id="back">返回</button><button class="primary" id="confirm">确认批量归档</button></div>')
   bind('#back',()=>openTab('notes'))
   bind('#confirm',async()=>{await api('organize',{op:'archive',rev:plan.rev,requestId:crypto.randomUUID(),confirm:true});archived=true;query='';offset=0;await openTab('notes');toast('已归档，可撤销')})
 })
 bind('#undo',async()=>{await api('organize',{op:'undo',requestId:crypto.randomUUID(),rev:d.rev});archived=false;query='';offset=0;await openTab('notes');toast('已撤销整理')})
 const download=async format=>{
   const link=document.createElement('a')
   link.href=URL.createObjectURL(new Blob([await api('export',{format})],{type:'text/plain;charset=utf-8'}))
   link.download='口袋便签.'+format;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
 }
 bind('#md',()=>download('md'));bind('#jsonFile',()=>download('json'))
}
async function editor(n){
 const rev=ui.rev()
 editPin(true)
 scene(n?'编辑便签':'新建便签','<form id="edit"><label>内容<textarea name="text" rows="5" required maxlength="6000" placeholder="记下今天想做的事…">'+esc(n?.text)+'</textarea></label>'+
 (n?.photo?'<button type="button" id="attached">'+icon('image')+' 查看关联照片</button>':'')+
 '<label>分类<input name="category" maxlength="24" value="'+esc(n?.category??'未分类')+'"></label><label>标签<input name="tags" placeholder="逗号分隔" value="'+esc(n?.tags.join('，'))+'"></label>'+
 '<label><input type="checkbox" name="pinned" '+(n?.pinned?'checked':'')+'> 置顶，整理时保留</label><div class="tools"><button id="back" type="button">返回</button><button class="primary" id="save">保存便签</button>'+(n?'<button type="button" id="history">历史</button><button type="button" id="delete">删除</button>':'')+'</div></form><div id="versions"></div>')
 bind('#back',()=>openTab('notes'))
 bind('#attached',()=>life.preview(n.photo))
 const form=$('#edit')
 form.onsubmit=async e=>{
   e.preventDefault();$('#save').disabled=true
   const a=Object.fromEntries(new FormData(form))
   try{
    await tool('act',{op:'save',rev,requestId:crypto.randomUUID(),id:n?.id,text:a.text,category:a.category,tags:a.tags.split(/[,，]/).map(t=>t.trim()).filter(Boolean),pinned:!!a.pinned})
    archived=!!n?.archived;query='';offset=0;await openTab('notes');toast('已保存到本地')
   }catch(err){toast(err.message)}finally{if($('#save'))$('#save').disabled=false}
 }
 bind('#history',async()=>{
   const history=await api('history',{id:n.id})
   $('#versions').innerHTML=history.map(v=>'<div class="card"><small>'+date(v.updated)+'</small><p>'+esc(v.text)+'</p></div>').join('')||'<small>暂无旧版本</small>'
 })
 bind('#delete',async()=>{
   if($('#delete').textContent!=='确认删除'){$('#delete').textContent='确认删除';return}
   await api('organize',{op:'delete',id:n.id,rev,requestId:crypto.randomUUID()})
   await openTab('notes')
 })
}

 return {open:notePage,editor,search:q=>{query=q;offset=0}}
}
