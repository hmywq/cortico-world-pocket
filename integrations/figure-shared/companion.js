import { geminiKit, followSignal } from './gemini.js'
import { animatePose, createPhone, mountProp, poseKit, profileFor, mobile } from './pocket-prop.js'

// API 2 adapter, never modifies the user's original figure. The same bridge is exercised on the stage.
export async function attachXingli(base,opts,makeFigure,external) {
  return attachBody('xingli',base,opts,makeFigure,external)
}
export async function attachBody(id,base,opts,makeFigure,external) {
  const {host,kit}=opts
  const profile=profileFor(id)
  const shenshen=profile.kind==='shenshen'
  const prop=shenshen?(await import('./shenshen.js')).mountShenshen(kit,host.root,base)
    :profile.kind==='frames'?null:mountProp(host.root,profile)
  let lastStatus=null, lastMode='',stageState,body,held=false, priorStill=false,airborne=false
  const own=!external && createPhone(s=>{stageState=s;drawProp()})
  const current=()=>external?external():stageState??own.state()
  const signal=own && opts.asset && base.pathname?.endsWith('-pocket/') ? followSignal(opts.asset,own,profile) : null
  const pose=animatePose(current,()=>performance.now())
  if(profile.kind==='rig'){
    const figure=await makeFigure(base,{...opts,kit:poseKit(kit,pose)})
    const render=figure.draw
    figure.draw=(g,face,frame)=>{
      const {amount:k,glance}=pose()
      render(g,face,k ? {...frame,look:[2*k,(4-5*glance)*k]}:frame)
    }
    body=kit.createBody(host,{figure})
  }else{
    // Delegate with the original receiver. API 2 allows immutable bodies and optional methods.
    const adapter=shenshen?prop.kit:profile.kind==='frames'?geminiKit(kit,base,current):kit
    const source=await makeFigure(base,{...opts,kit:adapter})
    body={get z(){return source.z},words:source.words}
    for(const name of ['toStage','travelTarget','layout','step','do','set','resize','walk','move','stopWalk','pointer','drop','place','shift','cue','talk','setScheme','dispose']){
      if(typeof source[name]==='function')body[name]=source[name].bind(source)
    }
  }
  const set=body.set??(()=>{}), step=body.step,dispose=body.dispose??(()=>{})
  function drawProp(){
    if(!body)return
    const s=current(), l=body.layout()
    const active=s.held && l && !mobile(l.mode??'idle') && !l.pressing && (!shenshen||(!airborne&&s.phase!=='putting'))
    if(active!==held) {held=active;set({still:held||priorStill})}
    if(!prop)return
    if(!active){prop.update({...s,held:false},0,0);return}
    if(shenshen||profile.kind==='bubble'){
      const {W,H}=host.bounds()
      const x=l.bubble?.x??l.x??W/2,y=l.bubble?.y??l.box?.y??H/2
      prop.update(s,Math.min(W-78,Math.max(78,x)),Math.max(40,y-6))
      return
    }
    const p=body.toStage(...profile.hand)
    prop.update(s,p.x,p.y,host.bounds().S,l.facing)
  }
  function interrupt(){
    if(own)own.reset()
    prop?.update({held:false,phase:'rest'},0,0)
    if(held)set({still:priorStill})
    held=false
  }
  function minorPlacement(key,[x,y,ground]){
    const l=body.layout()
    if(airborne||!l||l.pressing||mobile(l.mode??'idle'))return false
    // place is absolute (its second argument is facing). Fixed floors omit layout.y.
    const dx=key==='place'?x-l.x:x
    const dy=key==='place'?(ground==null||l.y==null?0:ground-l.y):y??0
    return Math.hypot(dx,dy)<=2
  }
  body.set=s=>{
    if('duoAirborne' in s){
      airborne=!!s.duoAirborne
      if(airborne)interrupt()
    }
    if('still' in s)priorStill=!!s.still
    set(held?{...s,still:true}:s)
    if(own && 'status' in s && lastStatus!==s.status){
      lastStatus=s.status
      const app=({alarm:'clock',write:'notes',browse:'browser',search:'browser',read:'browser'})[s.status]
      if(app&&!own.state().owned)own.open(app)
    }
  }
  for(const key of ['walk','move','drop','shift','place','pointer','do']){
    const call=body[key]
    if(!call)continue
    body[key]=(...args)=>{
      const first=args[0]
      if(own&&key==='do'&&first==='pocket'){if(!own.state().owned)own.open('home');return true}
      if(own&&key==='do'&&first==='pocketoff'){signal?.dismiss();own.close();return true}
      if((key==='place'||key==='shift')&&minorPlacement(key,args))return call(...args)
      const touched=(key==='pointer'&&first==='down')||key==='drop'
      if((touched&&!shenshen)||(key==='do'&&first==='sleep'))signal?.dismiss()
      if(key==='pointer'?first==='down':key!=='do'||['walk','run','sleep','jump','dance','hop'].includes(first))interrupt()
      return call(...args)
    }
  }
  if(own&&Array.isArray(body.words))body.words=[...body.words,'pocket','pocketoff']
  body.step=(dt,draw)=>{
    // Duo Stage also sends non-drawing physics steps before a visible frame.
    if(draw!==false)signal?.step()
    step(dt,draw)
    if(own){
      const l=body.layout()
      const mode=l?.pressing?'drag':airborne?'air':l?.mode??'idle'
      if(lastMode!==mode){
        if((mode==='drag'&&!shenshen)||mode==='sleep'||mode==='hidden')signal?.dismiss()
        lastMode=mode;own.pose(mode)
      }
    }
    if(draw && (held||current().held))drawProp()
  }
  body.syncPocket=drawProp
  body.dispose=()=>{signal?.dispose();if(own)own.dispose();prop?.dispose();dispose()}
  return body
}

export async function createPocketBody(base,opts){
  const {createXingliFigure}=await import(new URL('figure.js',base).href)
  return attachXingli(base,opts,createXingliFigure)
}
