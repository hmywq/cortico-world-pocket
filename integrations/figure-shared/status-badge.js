// Opacity and lift are local to the badge. Host visibility and fullscreenFade remain independent.
export function statusFade(el) {
  const view=el.ownerDocument.defaultView
  const preference=view?.matchMedia?.('(prefers-reduced-motion: reduce)')
  let active, finish
  function cancel() {
    if(!active)return
    active.onfinish=null
    active.cancel()
    active=finish=undefined
    preference?.removeEventListener?.('change',reduce)
  }
  function reduce(event) {
    if(event.matches)finish?.()
  }
  return {
    get reduced(){return preference?.matches===true},
    to(opacity,duration=0,from=1,done,lift=0){
      if(active&&duration&&!preference?.matches)from=Number(view.getComputedStyle(el).opacity)
      cancel()
      el.style.opacity=String(opacity)
      if(!duration||!el.animate||preference?.matches||from===opacity){done?.();return}
      const frame=value=>lift?{opacity:value,transform:'translate(-50%,-100%) translateY('+(1-value)*lift+'px)'}:{opacity:value}
      const animation=el.animate([frame(from),frame(opacity)],{
        duration,easing:'cubic-bezier(.23,1,.32,1)',fill:'both'
      })
      active=animation
      finish=animation.onfinish=()=>{
        if(active!==animation)return
        cancel()
        done?.()
      }
      preference?.addEventListener?.('change',reduce)
    },
    cancel
  }
}

export function badgeMotion(el,content) {
  const surface=statusFade(el),copy=statusFade(content)
  let shown=false
  return {
    show(changed){
      if(!shown){
        shown=true
        el.hidden=false
        surface.to(1,188,0,undefined,6)
      }else if(changed)copy.to(1,110,.55)
    },
    hide(graceful=false){
      if(!shown&&(graceful||el.hidden))return
      shown=false
      copy.cancel()
      surface.to(0,graceful?120:0,1,()=>{el.hidden=true},4)
    },
    dispose(){surface.cancel();copy.cancel();el.remove()}
  }
}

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

const palettes={
  xingli:{light:['#6856a8','#383265','#ded8ff'],dark:['#342957','#19172e','#d1b3ff']},
  sushifish:{light:['#165983','#073355','#7ef1ff'],dark:['#0b405d','#051e37','#69e8ef']}
}
export function deviceInfo(device){
  const name=typeof device?.name==='string'?Array.from(device.name.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,'').trim()).slice(0,32).join(''):''
  return {name:name||'口袋手机',style:device?.style==='sushifish'?'sushifish':'xingli',mode:device?.mode==='dark'?'dark':'light'}
}

export function mountBadge(root){
  const el=root.ownerDocument.createElement('div')
  el.hidden=true
  el.setAttribute('role','status')
  el.style.cssText='position:absolute;z-index:4;pointer-events:none;transform:translate(-50%,-100%);'+
    'padding:6px 12px 7px 9px;border:1px solid transparent;border-radius:22px;white-space:nowrap;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;'+
    'color:#fcfbff;'+
    'box-shadow:inset 0 1px 0 #ffffff42,0 3px 9px #082d5040;font:600 13px/18px "Segoe UI","Microsoft YaHei",sans-serif'
  el.innerHTML='<span style="display:flex;align-items:center;gap:6px"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7ef1ff" stroke-width="2" '+
    'stroke-linejoin="round" stroke-linecap="round" style="flex:none"><path/></svg><span style="overflow:hidden;text-overflow:ellipsis"></span></span>'
  const content=el.firstChild,icon=el.querySelector('path'),label=el.querySelector('span span')
  const badge=badgeMotion(el,content)
  root.append(el)
  let last='',width=150
  function update(s,x,y,bounds={},box){
    if(!s.held||s.phase==='putting'){badge.hide(s.phase==='putting');return}
    const {name,style,mode}=deviceInfo(s.device)
    const [text,glyph]=captions.get(s.app)??captions.get('home')
    const key=[name,style,mode,text].join('/')
    const changed=last!==key
    const W=Number(bounds.W)||root.clientWidth||320,H=Number(bounds.H)||root.clientHeight||320
    if(changed){
      last=key
      el.dataset.style=style;el.dataset.mode=mode
      const [a,b,accent]=palettes[style][mode]
      el.style.background='linear-gradient(125deg,'+a+'f2,'+b+'f5)'
      el.style.borderColor=accent+'ab'
      el.querySelector('svg').setAttribute('stroke',accent)
      icon.setAttribute('d',icons[glyph])
      label.textContent=name+' · '+text
      el.setAttribute('aria-label',label.textContent)
      width=el.offsetWidth||Math.min(270,Math.max(150,50+Array.from(label.textContent).length*13))
    }
    const max=Math.min(270,Math.max(20,W-8))
    const half=Math.min(max,width)/2+3
    el.style.maxWidth=max+'px'
    // Use the pack's own bubble and face bounds. If the pet is against the top edge, move beside it.
    if(Number.isFinite(box?.y))y=Math.min(y,box.y-5)
    if(y<38&&box){
      const right=box.x+box.w+half+6,left=box.x-half-6
      if(right+half<=W||left>=half){
        x=right+half<=W?right:left
        y=Math.max(38,box.y+38)
      }else y=box.y+box.h+40
    }
    el.style.left=Math.round(Math.max(half,Math.min(W-half,x)))+'px'
    el.style.top=Math.round(Math.min(H-3,Math.max(38,y)))+'px'
    badge.show(changed)
  }
  return {update,hide:badge.hide,dispose:badge.dispose}
}
