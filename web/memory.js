const groups=[
 ['核心人格准则','人格','fingerprint'],['主人档案','档案','user-round'],['交接文档','交接','layers'],
 ['日常日志','日志','calendar-days'],['长期记忆','其他','book-open']
]
export function memoryView({$,api,screen,view,esc,icon,drawIcons,scene,bind,toast,current,companion}){
 let query='',filter='全部'
 async function directory(key){
  const result=await api('memory').catch(()=>null)
  if(!current(key))return
  if(!result){
    scene('记忆与交接','<p class="card">原生记忆暂未连接。本地便签和专注计时仍可使用。</p><button id="retryMemory">重新连接</button>')
    companion.study('memory')
    bind('#retryMemory',()=>directory(key))
    return
  }
  const {rows}=result
  const priority=row=>groups.findIndex(g=>g[0]===row.category)
  rows.sort((a,b)=>priority(a)-priority(b)||b.path.localeCompare(a.path,'zh-CN',{numeric:true}))
  scene('记忆与交接','<div class="searchBar">'+icon('search')+'<input type="search" id="filterMemory" maxlength="100" aria-label="搜索记忆" placeholder="搜索记忆与交接" value="'+esc(query)+'"></div>'+
    '<div class="chips">'+[['全部','全部'],...groups].map(([group,label])=>'<button data-filter="'+group+'" aria-pressed="'+(group===filter)+'">'+label+'</button>').join('')+'</div>'+
    '<div class="caption line"><b>GitMem · 原生记忆</b><span id="count"></span></div><div id="memoryList"></div><button id="loadMore" hidden>再看一些</button>',-1)
  companion.study('memory')
  const list=$('#memoryList'),more=$('#loadMore'),count=$('#count')
  let round=0,timer
  async function search(){
    const seq=++round,word=query.trim().toLowerCase()
    const candidates=rows.filter(r=>filter==='全部'||r.category===filter)
    list.replaceChildren();more.hidden=true
    let cursor=0,total=0
    const alive=()=>current(key)&&seq===round&&list.isConnected
    async function batch(){
      more.disabled=true
      do{
        const page=candidates.slice(cursor,cursor+6)
        cursor+=page.length
        if(!page.length)break
        const snippets=await api('memory-excerpts',{paths:page.map(r=>r.path),q:word})
        if(!alive())return
        page.forEach((row,i)=>{
          const {path,category,title}=row
          if(word&&!snippets[i].matches&&!([path,category,title].join(' ').toLowerCase().includes(word)))return
          const index=priority(row)
          const btn=list.ownerDocument.createElement('button')
          btn.className='journal';btn.title=path
          btn.innerHTML='<span class="symbol tone'+index+'">'+icon(groups[index][2])+'</span><span class="snippet"><strong>'+esc(title)+(title!==category&&category!=='交接文档'?'<em>'+category+'</em>':'')+'</strong><small>'+esc(snippets[i].summary)+'</small></span>'+icon('chevron-right')
          btn.onclick=async()=>{
            if(btn.disabled)return
            btn.disabled=true
            try{
              const file=await api('memory',{path})
              if(!alive())return
              ++round
              detail(key,row,file)
            }catch(err){toast(err.message)}finally{btn.disabled=false}
          }
          list.append(btn);total++
        })
        drawIcons()
        count.textContent=total+' 条'
      }while(word&&cursor<candidates.length&&cursor%30!==0)
      if(!alive())return
      more.hidden=cursor>=candidates.length;more.disabled=false
      if(!total&&more.hidden){count.textContent='0 条';list.textContent=word?'没找到相关记忆':'暂无文档'}
    }
    more.onclick=()=>batch().catch(err=>toast(err.message))
    count.textContent='…'
    await batch()
  }
  function update(delay=0){
    ++round;clearTimeout(timer)
    timer=setTimeout(()=>{if(current(key)&&list.isConnected)void search().catch(err=>toast(err.message))},delay)
  }
  $('#filterMemory').oninput=e=>{query=e.target.value;update(210)}
  for(const btn of view.querySelectorAll('[data-filter]'))btn.onclick=()=>{
    filter=btn.dataset.filter
    for(const b of view.querySelectorAll('[data-filter]'))b.setAttribute('aria-pressed',String(b===btn))
    update()
  }
  await search()
 }
 function detail(key,row,file){
  const back=()=>directory(key)
  scene(row.category,'<section id="memoryDetail"><div class="docHead"><strong>'+esc(row.title)+'</strong><small>'+esc(row.path)+'</small></div>'+
    '<article class="reading" id="docBody"></article><div class="docButtons"><button id="removeMemory">'+icon('trash-2')+' 删除</button><button class="primary" id="editMemory">'+icon('pencil')+' 编辑</button></div></section>')
  const section=$('#memoryDetail')
  const article=$('#docBody')
  for(const block of (file.content||'（空白文档）').split(/\r?\n\s*\r?\n/)){
    const heading=/^#{1,6}[ \t]+([^\r\n]+)(?:\r?\n|$)/.exec(block)
    if(heading){
      const h=article.ownerDocument.createElement('h4')
      h.textContent=heading[1];article.append(h)
    }
    const body=block.slice(heading?.[0].length??0)
    if(body){
      const p=article.ownerDocument.createElement('p')
      p.textContent=body;article.append(p)
    }
  }
  bind('#up',async()=>{await back();if(current(key))$('#up').onclick=returnHome})
  function returnHome(){return $('[data-tab="home"]').click()}
  bind('#removeMemory',()=>review('remove'))
  bind('#editMemory',()=>{
    const input=section.ownerDocument.createElement('textarea')
    input.id='memoryDraft';input.setAttribute('aria-label','记忆正文');input.value=file.content
    article.replaceWith(input)
    const controls=$('.docButtons')
    controls.innerHTML='<button id="cancelEdit">取消</button><button class="primary" id="saveMemory" disabled>'+icon('check')+' 保存</button>'
    drawIcons()
    const save=$('#saveMemory')
    input.oninput=()=>{save.disabled=input.value===file.content}
    const cancel=()=>detail(key,row,file)
    bind('#up',cancel);bind('#cancelEdit',cancel)
    bind('#saveMemory',()=>review('write',input.value))
    input.focus()
  })
  async function review(op,content){
    const writing=op==='write'
    const plan=await api('memory-prepare',{op,path:file.path,baseRevision:file.revision,...(writing?{content}:{})})
    const cancel=()=>api('memory-cancel',{token:plan.token}).catch(()=>{})
    if(!current(key)||!section.isConnected){await cancel();return}
    const overlay=screen.ownerDocument.createElement('section')
    overlay.className='curtain'
    overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true')
    overlay.setAttribute('aria-labelledby','dangerTitle');overlay.setAttribute('aria-describedby','riskText')
    const label=writing?'保存修改':'删除文档'
    overlay.innerHTML='<div class="risk"><span class="hazard">'+icon('shield-alert')+'</span><h3 id="dangerTitle">确认'+label+'？</h3><strong>'+esc(plan.path)+'</strong>'+
      '<p>'+esc(plan.reason)+'</p><p id="riskText">'+esc(plan.impact)+'</p>'+
      '<div class="row"><button id="dismissRisk">取消</button><button class="danger" id="confirmRisk">确认'+(writing?'保存':'删除')+'</button></div></div>'
    const siblings=Array.from(screen.children).filter(el=>!el.inert)
    for(const el of siblings)el.inert=true
    screen.append(overlay);drawIcons()
    const no=$('#dismissRisk'),yes=$('#confirmRisk')
    no.focus({preventScroll:true})
    function leave(){overlay.remove();for(const el of siblings)el.inert=false}
    no.onclick=()=>{leave();void cancel();$('#memoryDraft')?.focus()}
    overlay.onkeydown=e=>{
      if(e.key==='Escape')no.click()
      if(e.key==='Tab'){e.preventDefault();(e.target===no?yes:no).focus()}
    }
    yes.onclick=async()=>{
      if(yes.disabled)return
      yes.disabled=no.disabled=true
      let result
      try{
        result=await api('memory-confirm',{token:plan.token,confirm:true})
      }catch{leave();toast('未核实结果，请重新打开文档核对');return}
      leave()
      if(!result.ok){
        toast('原文已变更，本次未覆盖。请保留草稿后重新打开。')
        return
      }
      const status=writing?'已保存':'已删除'
      toast(status+(result.committed?' · 可在原生「版本历史」找回旧稿':' · Git 未提交，请检查原生版本历史'),5400)
      if(writing)detail(key,row,{...file,content,revision:result.revision})
      else await back().then(()=>{$('#up').onclick=returnHome}).catch(()=>toast('已删除，请刷新目录'))
    }
  }
 }
 return directory
}
