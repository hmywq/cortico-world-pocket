// Cortico loads this ES module as a standalone panel.
export default { panels: { phone: { mount } } }
export async function mount(ctx) {
  const box=ctx.root.ownerDocument.createElement('section')
  const title=document.createElement('h3'), status=document.createElement('p'), feed=document.createElement('div')
  title.textContent='星璃的口袋手机'
  const output=document.createElement('pre')
  output.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:460px;overflow:auto'
  box.append(title,status,feed,output)
  ctx.root.replaceChildren(box)
  const names={clock:'闹钟',home:'手机',browser:'浏览器',notes:'便签'}
  ctx.stream({message(data){
    const e=JSON.parse(data)
    if(e.type==='phone')status.textContent=({waiting:'等待停稳',drawing:'掏出手机',using:'正在操作',putting:'收起手机',rest:'已收起'})[e.state.phase]+' · '+names[e.state.app]+' '+e.state.line
  }})
  const run=(label,callback)=>{
    const b=document.createElement('button')
    b.textContent=label; b.style.cssText='padding:7px 13px;margin:4px;cursor:pointer;border-radius:12px'
    b.onclick=async()=>{b.disabled=true;try{await callback()}catch{output.textContent='本机只读服务未连接或请求失败'}finally{b.disabled=false}}
    feed.append(b)
  }
  const call=(method,a={})=>ctx.invoke(method,[a])
  const show=async(method,a)=>{const r=await call(method,a);output.textContent=JSON.stringify(r.data??r,null,2)}
  run('看看手机',()=>show('act',{op:'open'}))
  run('收起手机',()=>show('act',{op:'close'}))
  run('原生闹钟',()=>show('read',{kind:'alarms'}))
  run('记忆目录（只读）',()=>show('memory'))
  const input=document.createElement('textarea')
  input.placeholder='便签内容、关键词、网页地址、BV 号或记忆目录中的文件名'
  input.style.cssText='display:block;width:94%;margin:8px 4px;min-height:70px'
  feed.append(input)
  run('保存便签',async()=>show('act',{op:'save',requestId:crypto.randomUUID(),rev:(await call('state')).rev,text:input.value}))
  run('查便签',()=>show('notes',{q:input.value}))
  run('读原生记忆',()=>show('memory',{path:input.value}))
  run('阅读网页',()=>show('read',{kind:'page',url:input.value}))
  run('查百科',()=>show('read',{kind:'search',q:input.value}))
  run('搜 B 站',()=>show('read',{kind:'bili',q:input.value}))
  for(const [kind,label] of [['info','简介与分P'],['subtitles','字幕'],['comments','热评']])
    run(label,()=>show('read',{kind,bvid:input.value.trim()}))
}
