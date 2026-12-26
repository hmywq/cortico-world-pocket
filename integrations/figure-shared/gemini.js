// The original pack owns all ordinary drawing. Only replace its content while the hands are busy.
// action-058 18–24 draws the phone, 25–33 looks down at it. Later frames contain the game reaction.
export function geminiKit(kit,base,state) {
  return {...kit,createBody(host,options){
    const figure=options.figure, draw=figure.draw.bind(figure)
    let normal,group,image,screen,icon,shine,dot,phase='',since=0,prev=-1
    function init(parent){
      const node=()=>parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg','g')
      normal=node();group=node()
      group.setAttribute('data-pocket','')
      // Same crop, logo coordinates and reflection as the native .shenshen-frame.
      group.setAttribute('transform','translate(128 256) scale('+(-256/305)+' '+256/305+') translate(-323 -323)')
      group.innerHTML='<image width="640" height="360" preserveAspectRatio="none"/>'+
        '<g><ellipse rx="33" ry="23" fill="#bcdfff" opacity=".12"/>'+
        '<rect x="-17" y="-10" width="34" height="20" rx="4.5" fill="#6656a8" stroke="#dbccff" stroke-width="1.25"/>'+
        '<path d="M-15 -5Q-15 -8 -12 -8H13L-12 1Z" fill="#d0bcff" opacity=".3"/>'+
        '<path fill="none" stroke="#fff8fe" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65"/>'+
        '<circle cx="-12" cy="5" r="2" fill="#a8ffff"/></g>'
      image=group.firstChild;screen=group.lastChild;shine=screen.firstChild;icon=screen.children[3];dot=screen.lastChild
      parent.append(normal,group)
    }
    figure.draw=(parent,face,frame)=>{
      if(!normal||normal.parentNode!==parent)init(parent)
      const s=state()
      if(phase!==s.phase){phase=s.phase;since=frame.t}
      if(!s.held||!['idle','sit','stand','look'].includes(frame.mode)){
        normal.removeAttribute('display');group.setAttribute('display','none')
        return draw(normal,face,frame)
      }
      normal.setAttribute('display','none');group.removeAttribute('display')
      const t=Math.max(0,frame.t-since),tick=Math.floor(t*12)
      const f=phase==='drawing'?18+Math.min(6,Math.floor(t*27)):
        phase==='putting'?Math.max(16,25-Math.floor(t*46)):25+8-Math.abs(8-tick%16)
      if(prev!==f){
        image.setAttribute('href',new URL('anim/action-058/f_'+String(f).padStart(4,'0')+'.webp',base).href)
        prev=f
      }
      if(f<22){screen.setAttribute('display','none');return}
      screen.removeAttribute('display')
      const y=[205,205,205,201,198,197,197,196,196,196,196,196][f-22]
      screen.setAttribute('transform','translate(318 '+y+') scale(-1 1)')
      icon.setAttribute('d',({
        clock:'M0 -6a6 6 0 1 0 .01 0M0 -4V0L3 2',
        notes:'M-5 -4H5M-5 0H5M-5 4H1',
        video:'M-3 -5L5 0 -3 5Z',browser:'M0 -6a6 6 0 1 0 .01 0M-5 0H5M0 -6Q6 0 0 6Q-6 0 0 -6'
      })[s.app]??'M0 -7Q1 -1 7 0Q1 1 0 7Q-1 1 -7 0Q-1 -1 0 -7Z')
      const tap=(1+Math.cos(9*t))/2
      shine.setAttribute('opacity',String(.09+.09*tap))
      dot.setAttribute('r',String(s.app==='video'?1:1+1.4*tap))
    }
    return kit.createBody(host,options)
  }}
}

// A sandboxed installed figure may only read its own files. A lease never carries notes, URLs or text.
export function followSignal(asset,phone){
  let next=0,reading=false,seen='',until=0
  const life=new AbortController()
  return {
    step(){
      const now=Date.now()
      if(until&&now>until){until=0;phone.close()}
      if(reading||now<next)return
      reading=true;next=now+(until?350:850)
      fetch(asset('pocket-state.json'),{cache:'no-store',credentials:'omit',redirect:'error',signal:life.signal})
        .then(r=>r.ok?r.json():null).then(s=>{
          if(life.signal.aborted||!s||typeof s.id!=='string')return
          if(seen===s.id){if(until)until=s.until;return}
          seen=s.id;until=0
          if(!['clock','home','notes','browser','memory','video'].includes(s.app)||!(s.until>Date.now()))return phone.close()
          until=s.until
          phone.open(s.app,'',true)
        }).catch(()=>{}).finally(()=>{reading=false})
    },
    dispose(){life.abort()}
  }
}
