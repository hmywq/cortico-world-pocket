import { apps, phoneMotion } from './pocket-prop.js'
import {statusFade,deviceInfo} from './status-badge.js'

// The original pack owns all ordinary drawing. Only replace its content while the hands are busy.
// action-058 18–24 draws the phone, 25–33 looks down at it. Later frames contain the game reaction.
export function geminiKit(kit,base,state) {
  return {...kit,createBody(host,options){
    const figure=options.figure, draw=figure.draw.bind(figure)
    let normal,group,image,screen,icon,shine,dot,phase='',since=0,prev=-1,lastFace,reaction=0
    let screenFade,iconFade,screenMode,lastIcon
    function init(parent){
      screenFade?.cancel();iconFade?.cancel()
      screenMode=lastIcon=undefined
      prev=-1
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
      screenFade=statusFade(screen);iconFade=statusFade(icon)
      parent.append(normal,group)
    }
    function showScreen(mode){
      if(mode===screenMode)return
      const visible=screenMode==='active'
      screenMode=mode
      if(mode==='hidden'){
        screen.setAttribute('display','none')
        screenFade.to(0);iconFade.cancel()
      }else{
        screen.removeAttribute('display')
        if(mode==='putting')screenFade.to(0,80,visible?1:0)
        else screenFade.to(1,140,0)
      }
    }
    figure.draw=(parent,face,frame)=>{
      if(!normal||normal.parentNode!==parent)init(parent)
      const s=state()
      if(phase!==s.phase){phase=s.phase;since=frame.t}
      if(frame.face!==lastFace){
        lastFace=frame.face
        if(s.phase==='using'&&['shy','happy','wink','love','surprised'].includes(lastFace))reaction=frame.t+.7
      }
      if(!s.held||frame.t<reaction||!['idle','sit','stand','look'].includes(frame.mode)){
        normal.removeAttribute('display');group.setAttribute('display','none')
        showScreen('hidden')
        return draw(normal,face,frame)
      }
      normal.setAttribute('display','none');group.removeAttribute('display')
      const t=Math.max(0,frame.t-since)
      const {tap,glance,sway}=phoneMotion(s.app,t)
      const f=phase==='drawing'?18+Math.min(6,Math.floor(t*27)):
        phase==='putting'?Math.max(16,25-Math.floor(t*46)):25+Math.round((1-glance)*(6+sway+tap))
      if(prev!==f){
        image.setAttribute('href',new URL('anim/action-058/f_'+String(f).padStart(4,'0')+'.webp',base).href)
        prev=f
      }
      if(f<22){showScreen('hidden');return}
      const wasActive=screenMode==='active'
      showScreen(phase==='putting'?'putting':'active')
      const y=[205,205,205,201,198,197,197,196,196,196,196,196][f-22]
      screen.setAttribute('transform','translate(318 '+y+') scale(-1 1)')
      const path=({
        clock:'M0 -6a6 6 0 1 0 .01 0M0 -4V0L3 2',
        notes:'M-5 -4H5M-5 0H5M-5 4H1',
        qq:'M-6 6L-5 3Q-7 1 -7 -1Q-7 -6 0 -6T7 -1Q7 4 0 4H-2ZM-3 -1h.1M0 -1h.1M3 -1h.1',
        stickers:'M6 1V-2Q6 -6 2 -6H-2Q-6 -6 -6 -2V2Q-6 6 -2 6H1L6 1H4Q1 1 1 4V6M-2.5 -2v.4M2 -2v.4M-3 1Q-2 3 0 2',
        album:'M-6 -5H6V5H-6ZM-6 3L-2 -1L1 2L3 0L6 3M2 -3h1',
        music:'M-3 3V-4L5 -6V1M-3 3a2 2 0 1 1 -1 -1M5 1a2 2 0 1 1 -1 -1',
        footprint:'M-5 -6V3L0 -1L5 3V-6M-5 6H5',
        starpost:'M-7 -5H7V5H-7ZM-7 -5L0 1L7 -5',
        about:'M0 -6a6 6 0 1 0 .01 0M0 -3v.2M-1 0H0V3M-1.4 3H1.4',
        video:'M-3 -5L5 0 -3 5Z',browser:'M0 -6a6 6 0 1 0 .01 0M-5 0H5M0 -6Q6 0 0 6Q-6 0 0 -6'
      })[s.app]??'M0 -7Q1 -1 7 0Q1 1 0 7Q-1 1 -7 0Q-1 -1 0 -7Z'
      if(lastIcon!==path){
        lastIcon=path
        icon.setAttribute('d',path)
        if(wasActive&&screenMode==='active')iconFade.to(1,100,.55)
      }
      const reduced=screenFade.reduced, pulse=reduced?0:tap
      shine.setAttribute('opacity',String(.09+.09*pulse))
      dot.setAttribute('cx',String(!reduced&&s.app==='qq'&&sway>0?12:-12))
      dot.setAttribute('cy',String(s.app==='browser'?4-8*pulse:5))
      dot.setAttribute('r',String(1+pulse*(s.app==='video'?0.45:1.4)))
    }
    return kit.createBody(host,options)
  }}
}

// Only a short device label and palette may accompany a scene. No chat, notes or media.
export function followSignal(asset,phone,profile){
  const shenshen=profile?.kind==='shenshen'
  let device,next=0,reading=false,seen='',dismissed='',until=0
  const life=new AbortController()
  function dismiss(){dismissed=seen;until=0}
  return {
    dismiss,get device(){return device},
    step(){
      const now=Date.now()
      if(until&&now>=until){until=0;phone.close()}
      if(reading||now<next)return
      reading=true;next=now+(until?350:850)
      fetch(asset('pocket-state.json'),{cache:'no-store',credentials:'omit',redirect:'error',signal:life.signal})
        .then(r=>r.ok?r.json():null).then(s=>{
          if(life.signal.aborted||!s||typeof s.id!=='string')return
          const same=seen===s.id
          seen=s.id
          const known=typeof s.app==='string'&&(Object.hasOwn(apps,s.app)||(shenshen&&['reels','game'].includes(s.app)))
          if(!s.id||!known||!Number.isFinite(s.until)||s.until<=Date.now()){
            if(!same||until)phone.close()
            until=0
            return
          }
          if(dismissed===s.id)return
          const {phase,mode}=phone.state()
          if(shenshen&&mode==='drag')return
          if(['drag','hidden','sleep'].includes(mode))return dismiss()
          device=deviceInfo(s.device)
          until=s.until
          // Only a reset needs recovery. open() already waits for 350 ms of stillness.
          if(!same||phase==='rest')phone.open(s.app,'',true)
        }).catch(()=>{}).finally(()=>{reading=false})
    },
    dispose(){life.abort()}
  }
}
