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

// Keep the native renderer running underneath. Only swap visibility after the requested WebP loads.
export function mountShenshen(kit,root,base){
  const failed=new Set()
  let available=[],native,image,clip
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
      return kit.createBody(host,options)
    }},
    update(s){
      if(!s.held||s.phase==='putting'){restore();return}
      const wanted=clips.get(s.app)??clips.get('home')
      show(available.includes(wanted)&&!failed.has(wanted)?wanted:available.find(c=>!failed.has(c)))
    },
    dispose:restore
  }
}
