// Both the sandbox and the optional API 2 companion consume this event-driven clock.
const profiles = new Map([
  ['xingli', { kind:'rig', hand:[163,194], shoulder:[107,164.4], neck:[128,158.8] }],
  ['gemini-pet', { kind:'frames' }],
  ...['coo','kitten','whale'].map(id => [id, { kind:'bubble' }])
])
export const profileFor = id => profiles.get(id) ?? { kind:/^shenshen(?:-|$)/.test(id)?'shenshen':'bubble' }
export const delay = { settle:350, draw:260, put:200, use:90000 }
export const phases = { rest:'已收起', waiting:'等待停稳', drawing:'掏出手机', using:'正在操作', putting:'收起手机' }
export const apps = { home:'口袋手机', study:'口袋书房', arcade:'口袋游乐厅', clock:'闹钟', notes:'便签', browser:'浏览器', video:'一起看', cinema:'小电视', store:'应用商店', memory:'原生记忆', qq:'消息', stickers:'表情', album:'相册', music:'听歌', footprint:'足迹', starpost:'星邮', about:'本机' }
export const mobile = mode => !['idle','sit','look','stand'].includes(mode)
export function createPhone(onChange) {
  let phase='rest', app='home', line='', mode='idle', pinned=false, timer, lease, queued, owned=false
  const state = () => ({ phase,app,line,mode,pinned,held:['drawing','using','putting'].includes(phase),owned })
  const emit = () => onChange(state())
  function cancel() { clearTimeout(timer); clearTimeout(lease); clearTimeout(queued) }
  function reset() {
    cancel(); phase='rest'; app='home'; line=''; owned=false; emit()
  }
  function close() {
    if (phase==='putting' || phase==='rest') return
    if (phase==='waiting') {pinned=false;return reset()}
    cancel(); phase='putting'; owned=false; pinned=false; timer=setTimeout(reset,delay.put); emit()
  }
  function renew() {
    clearTimeout(lease)
    if (!owned&&!pinned) lease=setTimeout(close,delay.use)
  }
  function settle() {
    clearTimeout(timer)
    if (mobile(mode)) return
    timer=setTimeout(() => {
      clearTimeout(queued); phase='drawing'
      timer=setTimeout(() => { phase='using'; renew(); emit() },delay.draw)
      emit()
    }, delay.settle)
  }
  return {
    state, close, reset,
    dispose:cancel,
    touch() { if(phase==='using')renew() },
    pin(value) { pinned=!!value; if(phase==='using')renew(); emit() },
    open(next, text='', manual=false) {
      if (mode==='hidden'||mode==='sleep'||mode==='drag') return
      app=next; line=text; owned=manual
      if (phase==='rest') {
        phase='waiting'; queued=setTimeout(reset,15000); settle()
      } else if (phase==='putting' || phase==='using') {
        clearTimeout(timer); phase='using'; renew()
      }
      emit()
    },
    pose(next) {
      if (mode===next) return
      mode=next
      if (['drag','hidden','sleep'].includes(mode) || (mobile(mode) && state().held)) return reset()
      if (phase==='waiting') settle()
      emit()
    }
  }
}

// Prop uses the same 256-unit space as the figure. The label never contains private notes.
export function mountProp(root, profile) {
  const el = root.ownerDocument.createElement('div')
  el.hidden=true
  el.setAttribute('aria-hidden','true')
  const isRig = profile.kind==='rig'
  el.style.cssText = 'position:absolute;pointer-events:none;transform-origin:50% 85%;z-index:4;transition:opacity .16s, transform .2s cubic-bezier(.23,1,.32,1);opacity:0;'
  if (isRig) {
    el.style.cssText+='width:29px;height:48px;border-radius:7px;box-sizing:border-box;background:linear-gradient(135deg,#fff,#bfacff 48%,#a6e7ff);padding:2px;box-shadow:0 0 0 1px #454268,0 3px 7px #3b216d52;'
    el.innerHTML='<div style="height:100%;border-radius:5px;background:linear-gradient(155deg,#373076,#8e79ea 65%,#5ecddc);color:white;display:grid;justify-items:center;align-content:center;gap:2px;font:600 6px system-ui"><span style="background:#202041;width:9px;height:2px;position:absolute;top:4px;border-radius:3px"></span><b style="font-size:15px"></b><small style="font-size:6px"></small><span style="border-bottom:1px solid white;width:9px;position:absolute;bottom:4px"></span></div><i style="display:block;position:absolute;background:#ffe9e3;border:1px solid #665273;border-radius:9px;width:8px;height:6px;bottom:6px;left:-4px"></i>'
  } else {
    el.style.cssText+='white-space:nowrap;background:#fff;color:#3b3566;border:1px solid #cec7ef;border-radius:17px;padding:7px 12px;font:600 14px system-ui;box-shadow:0 3px 10px #66568822'
    el.setAttribute('role','status')
  }
  root.append(el)
  let last=''
  return {
    update(s, x, y, size=1, facing=1) {
      const entering=el.hidden
      const visible=s.held && s.phase!=='putting'
      const key=[s.phase,s.app,s.held,x,y,size,facing].join('/')
      if (last===key) return
      last=key
      el.hidden=!s.held
      el.style.left=x+'px'; el.style.top=y+'px'
      el.style.opacity=visible?'1':'0'
      const transform=isRig
        ? 'translate(-50%,-85%) scale('+size+') translateY('+(visible?0:24)+'px) rotate('+(visible?9:38)*facing+'deg)'
        : 'translate(-50%,-100%)'
      el.style.transform=transform
      if(entering&&visible&&isRig&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        el.animate([{opacity:0,transform:'translate(-100%,-30%) scale('+size+') rotate(45deg)'},{opacity:1,transform}],{duration:delay.draw,easing:'cubic-bezier(.23,1,.32,1)'})
      }
      if (isRig) {
        el.querySelector('b').textContent=({clock:'◷',notes:'✎',browser:'◎',memory:'▤',qq:'✉',stickers:'☻',album:'▣',footprint:'◴',starpost:'✉',music:'♫',about:'ⓘ'})[s.app]??'✦'
        el.querySelector('small').textContent=apps[s.app]??'手机'
        el.querySelector('i').style.scale=facing<0?'-1 1':'1'
      } else {
        el.style.opacity=s.held?'1':'0'
        el.textContent=phases[s.phase]+(s.phase==='using'?' · '+(apps[s.app]??'手机'):'')
      }
    },
    dispose:()=>el.remove()
  }
}

// Follow the same hand and gaze rhythm in frame packs and rigs. t is elapsed seconds.
export function phoneMotion(app,t){
  const typing=app==='qq'||app==='notes', watching=app==='video'
  const glance=((1+Math.cos(t*(typing?1.1:watching?0.72:0.91)))/2)**10
  const sway=Math.sin(t*2.1)*.7+Math.sin(t*3.7)*.3
  const beat=t*(typing?14:watching?1.8:5)+.6*Math.sin(t*2)
  const tap=Math.max(0,Math.sin(beat))**3*(1-glance)
  return {glance,sway,tap}
}

// Hook only the public renderer supplied to our own figure instance.
export function poseKit(kit, pose) {
  return {...kit, createRig(...args) {
    const rig=kit.createRig(...args)
    return {...rig, render(st) {
      const {amount:k,tap,glance,sway}=pose()
      if(k>0) {
        st.neck.a+=(8-9*glance+1.8*sway)*k; st.neck.ty+=(3-3*glance+tap)*k
        st.armNear.a+=(-75+tap*9-st.armNear.a)*k
        st.armFar.a+=(-28-2*tap-st.armFar.a)*k
        st.waist.a+=(3+1.4*sway)*k
      }
      rig.render(st)
    }}
  }}
}
export function animatePose(model, now) {
  let start=0, from=0, target=0, amount=0
  return () => {
    const s=model(), t=now(), next=s.held && s.phase!=='putting'?1:0
    if (next!==target) { from=amount; start=t; target=next }
    const u=Math.min(1,(t-start)/(target?delay.draw:delay.put))
    amount=s.held ? from+(target-from)*(1-(1-u)**3) : 0
    return {amount,...phoneMotion(s.app,s.phase==='using'?(t-start)/1000:0)}
  }
}
