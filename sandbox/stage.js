import {attachXingli} from './companion.js'
import {mountProp,profileFor} from './pocket-prop.js'

export async function mountStage(api,readState,notify){
 const root=document.querySelector('#body'), cue=document.querySelector('#cue')
 const stage=document.querySelector('#stage')
 let body=null,rig=true,motion='idle',grab=null,generation=0
 const bubble=mountProp(root,profileFor('guest'))
 let fallback,raf=0,stepTime=0,x=.49,walk,frames=0,windowStart=0,ready=false,hideNow=false
 let reported=0, totalFrames=0, lastHeld=false
 const state=()=>hideNow||!rig?{phase:'rest',held:false,app:'home'}:readState()
 const bounds=()=>({W:root.clientWidth,H:root.clientHeight,floorY:root.clientHeight*.865,S:Math.min(root.clientHeight*.68,root.clientWidth*.73)/256})
 function update(){
   if(!ready)return
   const s=readState()
   const b=bounds(), l=body?.layout()
   if(body)body.syncPocket()
   if(fallback){
     fallback.style.width=230*b.S+'px'
     fallback.style.left=x*b.W+'px'
     fallback.style.top=b.floorY+'px'
     fallback.style.transform='translate(-50%,-100%) rotate('+(walk?Math.sin(performance.now()/70)*4:0)+'deg)'
   }
   const anchor=l?.bubble??{x:x*b.W,y:b.floorY-220*b.S}
   if(!rig||fallback)bubble.update(hideNow?{phase:'rest',held:false}:s,Math.max(89,Math.min(b.W-89,anchor.x)),Math.max(96,anchor.y-3))
   else bubble.update({phase:'rest',held:false},0,0)
   if(s.held&&!hideNow&&!raf)wake()
   if(lastHeld&&!s.held)wake()
   lastHeld=s.held
   if(!s.held||hideNow){frames=0;reported=0;windowStart=0;document.querySelector('#frames').textContent='0'}
 }
 function wake(){
   if(!raf&&ready)raf=requestAnimationFrame(tick)
 }
 function tick(now){
   raf=0
   const s=readState()
   if(stepTime&&now-stepTime<33 && (s.held||walk)){wake();return}
   const dt=Math.max(.001,Math.min(.05,(now-stepTime)/1000||.016));stepTime=now
   if(walk && fallback){
     const k=Math.min(1,(now-walk.start)/1000)
     x=walk.from+(walk.to-walk.from)*k
     if(k===1)arrive()
   }
   body?.step(dt,true)
   if(body){
     const layout=body.layout()
     x=layout.x/root.clientWidth
     if(!walk&&!grab&&motion==='air'&&!['air','drag','land','crouch'].includes(layout.mode))sendPose('idle')
   }
   update()
   if(s.held&&!hideNow){
     if(!windowStart)windowStart=now
     frames++;totalFrames++;root.dataset.frames=totalFrames
     if(now-windowStart>=500){
       reported=Math.round((frames-1)*1000/(now-windowStart))
       document.querySelector('#frames').textContent=String(reported)
       windowStart=now;frames=0
     }
   }
   if(walk||grab||motion==='air'||body?.layout().moving||s.held&&!hideNow)wake()
 }
 let sending=Promise.resolve()
 function sendPose(mode){
   motion=mode;hideNow=mode!=='idle'
   root.dataset.mode=mode
   if(hideNow) {body?.syncPocket();update()}
   const id=++generation
   sending=sending.then(()=>api('pose',{mode})).then(()=>{if(id===generation){hideNow=mode!=='idle';update();wake()}}).catch(e=>notify(e.message))
 }
 function arrive(){
   if(!walk)return
   walk=null;sendPose('idle')
 }
 const host={root,bounds,start:{x:root.clientWidth*x,facing:1},sound(){},
  emit(kind){if((kind==='arrived'||kind==='interrupted')&&walk&&!grab)arrive()}}
 const available=await (await fetch('/assets-ready')).json()
 if(available.ready){
   const kit=await import('/kit/body.js')
   const {createXingliFigure}=await import('/xingli/figure.js')
   // A CPU rig maps the same arm, waist and head transforms when WebGL is unavailable.
   const {canvasRig}=await import('./shape.js')
   const probe=document.createElement('canvas').getContext('webgl')
   const hasGL=!!probe
   probe?.getExtension('WEBGL_lose_context')?.loseContext()
   const runtime=hasGL?kit:{...kit,createRig:canvasRig}
   const model=await (await fetch('/xingli/model.json')).json()
   body=await attachXingli(new URL('/xingli/',location.href),{host,kit:runtime,model},createXingliFigure,state)
   body.set({roam:'off'})
   root.dataset.engine=hasGL?'API 2 · WebGL':'API 2 · Canvas'
 }else{
   fallback=document.createElement('div')
   fallback.className='sprite'
   fallback.innerHTML='<svg viewBox="0 0 230 222"><path fill="#ac9afa" d="M160 162q90-55 55 4-20 39-76 29Z"/><path d="M72 210l-6-86h95l-6 86Z" fill="#37326b"/><path fill="#a2a0fa" d="M25 33 13 3l52 21Q117 3 165 24L208 4l-8 62Q242 195 118 179 0 182 25 33Z"/><ellipse cx="114" cy="104" rx="80" ry="57" fill="#ffdfde"/><path fill="#716cc6" d="M29 99Q18 4 135 24q63-3 66 79L139 62l-18 41-32-36Z"/><ellipse cx="77" cy="109" rx="13" ry="17" fill="#c2558d"/><ellipse cx="148" cy="109" rx="13" ry="17" fill="#a66524"/><path d="M104 134q10 10 18 0" stroke="#753f56" fill="none"/></svg>'
   root.append(fallback);rig=false;root.dataset.engine='简化占位 · 未找到本机素材'
   document.querySelector('#rig').disabled=true
 }
 ready=true; cue.hidden=true
 root.dataset.mode=motion
 function choose(special) {
   rig=!!special&&!fallback
   document.querySelector('#rig').setAttribute('aria-pressed',String(rig))
   document.querySelector('#fallback').setAttribute('aria-pressed',String(!rig))
   body?.syncPocket();update();wake()
 }
 choose(rig)
 document.querySelector('#fallback').onclick=()=>choose(false)
 document.querySelector('#rig').onclick=()=>choose(true)
 document.querySelector('#walk').onclick=()=>{
   if(walk||grab)return
   const to=x>.5?.26:.74
   sendPose('walk')
   walk={from:x,to,start:performance.now()}
   if(body&&!body.walk(to*bounds().W,false,'lab'))arrive()
   wake()
 }
 const pt=e=>{const r=root.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
 root.onpointerdown=e=>{
   if(e.button!==0||grab)return
   const p=pt(e),box=body?.layout().box
   if(box&&(p.x<box.x||p.x>box.x+box.w||p.y<box.y||p.y>box.y+box.h))return
   grab={id:e.pointerId,dx:p.x-root.clientWidth*x}
   walk=null;root.setPointerCapture(e.pointerId)
   sendPose('drag');body?.pointer('down',p);wake()
 }
 root.onpointermove=e=>{
   if(grab?.id!==e.pointerId)return
   const p=pt(e)
   x=Math.min(.82,Math.max(.18,(p.x-grab.dx)/root.clientWidth))
   body?.pointer('move',p);wake()
 }
 function release(e){
   if(grab?.id!==e.pointerId)return
   grab=null
   body?.pointer('cancel',pt(e))
   if(body&&body.layout().mode==='drag')body.drop(pt(e))
   sendPose(body&&['air','drag','land','crouch'].includes(body.layout().mode)?'air':'idle');wake()
 }
 root.onpointerup=release;root.onpointercancel=release;root.onlostpointercapture=release
 const resize=new ResizeObserver(()=>{body?.resize();body?.place(x*root.clientWidth,x<.5?1:-1);wake()})
 resize.observe(stage)
 window.addEventListener('pagehide',()=>{cancelAnimationFrame(raf);resize.disconnect();body?.dispose();bubble.dispose()},{once:true})
 return {update,engine:root.dataset.engine}
}
