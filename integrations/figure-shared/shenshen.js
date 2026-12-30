// Shenshen exports a native animated WebP per clip. Keep the figure's own files intact.
const scenes=[
  ['工作状态-忙碌点按',['home','qq','stickers','about']],
  ['碎碎念-对屏碎碎念',['video','browser','cinema','reels']],
  ['下五子棋',['arcade','game']],
  ['悠闲哼歌',['music']],
  ['轻快记录',['notes','study','clock']],
  ['工作状态-清点归档',['album','memory','footprint','starpost']]
]
const clips=new Map(scenes.flatMap(([name,ids])=>ids.map(id=>[id,'ext/anim/random/'+name])))

const icons={
  phone:'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM10 18h4',
  chat:'M5 4h14q2 0 2 2v9q0 2-2 2h-8l-5 4v-4H5q-2 0-2-2V6q0-2 2-2ZM8 10h.1m3.9 0h.1m3.9 0h.1',
  film:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM10 8l6 4-6 4Z',
  game:'M5 3v18M19 3v18M3 5h18M3 19h18M5 12h14M12 5v14M12 9a3 3 0 1 0 .01 0',
  song:'M8 17V5l12-2v12M8 17a3 3 0 1 1-3-3h3m12 1a3 3 0 1 1-3-3h3',
  pen:'M4 20l1-5L17 3l4 4L9 19ZM14 6l4 4M13 20h8',
  photo:'M3 4h18v16H3ZM3 17l5-6 4 4 3-3 6 6M15 8h.1',
  clock:'M12 2a10 10 0 1 0 .01 0M12 6v6l4 2',
  mail:'M3 5h18v14H3ZM3 5l9 8 9-8'
}
const captions=new Map(Object.entries({
  home:['手机','phone'],about:['本机','phone'],qq:['聊天','chat'],stickers:['表情','chat'],
  video:['陪看','film'],browser:['浏览','film'],cinema:['看片','film'],reels:['刷片','film'],
  arcade:['下棋','game'],game:['下棋','game'],music:['听歌','song'],notes:['便签','pen'],
  study:['专注','pen'],clock:['闹钟','clock'],album:['相册','photo'],memory:['记忆','pen'],
  footprint:['足迹','photo'],starpost:['星邮','mail'],store:['商店','phone']
}))

function whaleBadge(root){
  const el=root.ownerDocument.createElement('div')
  el.hidden=true
  el.setAttribute('role','status')
  el.style.cssText='position:absolute;z-index:4;pointer-events:none;transform:translate(-50%,-100%);'+
    'padding:6px 12px 7px 9px;border:1px solid #adf4ffba;border-radius:22px;white-space:nowrap;'+
    'background:linear-gradient(125deg,#165983ef,#073355ee 60%,#0b4262ed);color:#eefcff;'+
    'box-shadow:inset 0 1px 0 #ffffff42,0 3px 9px #082d5040;font:600 13px/18px "Segoe UI","Microsoft YaHei",sans-serif'
  el.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7ef1ff" stroke-width="2" '+
    'stroke-linejoin="round" stroke-linecap="round" style="vertical-align:-4px;margin-right:6px"><path/></svg><span></span>'
  const icon=el.querySelector('path'),label=el.querySelector('span')
  root.append(el)
  let app
  return {el,show(id,x,y){
    if(app!==id||el.hidden){
      const [text,glyph]=captions.get(id)??captions.get('home')
      icon.setAttribute('d',icons[glyph])
      label.textContent='鲸海 Pro · '+text
      app=id;el.hidden=false
    }
    el.style.left=Math.round(x)+'px';el.style.top=Math.round(y)+'px'
  }}
}

// Keep the native renderer running underneath. Only swap visibility after the requested WebP loads.
export function mountShenshen(kit,root,base){
  const badge=whaleBadge(root)
  const failed=new Set()
  let available=[],native,image,clip,reactUntil=0
  function restore(){
    if(native)native.style.removeProperty('visibility')
    image?.remove()
    image=native=clip=undefined
  }
  function show(next){
    if(next===clip&&image?.parentNode&&root.contains(image))return
    restore()
    if(!next)return
    native=root.querySelector('image.shenshen-frame')
    if(!native)return
    const node=root.ownerDocument.createElementNS('http://www.w3.org/2000/svg','image')
    for(const key of ['x','y','width','height','preserveAspectRatio']){
      if(native.hasAttribute(key))node.setAttribute(key,native.getAttribute(key))
    }
    // All six clips are non-text. Native text clips retain their own facing logic.
    node.setAttribute('transform','translate(256 0) scale(-1 1)')
    node.setAttribute('data-pocket',next)
    node.style.visibility='hidden'
    image=node;clip=next
    node.onload=()=>{
      if(image!==node)return
      native.style.visibility='hidden'
      node.style.removeProperty('visibility')
    }
    node.onerror=()=>{
      if(image!==node)return
      failed.add(next)
      restore()
    }
    node.setAttribute('href',new URL(next+'/anim.webp',base).href)
    native.after(node)
  }
  return {
    kit:{...kit,createBody(host,options){
      const ext=options.figure?.extensions
      const inventory=new Set(Array.isArray(ext)?ext.map(e=>e?.clip):[])
      available=[...new Set(clips.values())].filter(c=>inventory.has(c))
      return kit.createBody({...host,emit(kind,detail){
        if(kind==='touch'&&(detail?.kind==='pet'||detail?.kind==='poke')){
          reactUntil=performance.now()+900
          badge.el.hidden=true
          restore()
        }
        host.emit?.(kind,detail)
      }},options)
    }},
    update(s,x,y){
      if(!s.held||s.phase==='putting'||performance.now()<reactUntil){
        badge.el.hidden=true
        restore()
        return
      }
      badge.show(s.app,x,y)
      const wanted=clips.get(s.app)??clips.get('home')
      show(available.includes(wanted)&&!failed.has(wanted)?wanted:available.find(c=>!failed.has(c)))
    },
    dispose(){restore();badge.el.remove()}
  }
}
