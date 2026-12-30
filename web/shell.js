import {horizon} from './scenery.js'
const modes=['portrait','landscape','theater']
const labels=['竖屏','横屏','影院']
const sizes=['紧凑','标准','放大']
const focusReasons={clear:'空闲',game:'游戏中',busy:'正忙',work:'工作中',unknown:'暂未识别',manual:'已手动接管'}
export const focusSetting=()=>'<section class="glass focusGuard"><button type="button" data-focus-toggle role="switch" aria-checked="true">游戏/干活自动后台玩</button><small data-focus-status role="status"></small></section>'
export function focusControls(root,api,bind,sync){
 let state={enabled:true,reason:'unknown',quiet:false},revision=0,pending=false
 function render(){
   const reason=focusReasons[state.reason]||focusReasons.unknown
   const status=state.quiet?'后台静音 · '+reason:!state.enabled?'自动后台已关闭':reason
   for(const el of root.querySelectorAll('[data-focus-status]'))if(el.textContent!==status)el.textContent=status
   for(const el of root.querySelectorAll('[data-focus-toggle]')){
     el.setAttribute('aria-checked',String(state.enabled));el.disabled=pending
   }
 }
 function update(next){
   if(typeof next?.enabled!=='boolean')return
   state=next;revision++;render();sync(state)
 }
 function mount(){
   for(const el of root.querySelectorAll('[data-focus-toggle]'))bind(el,async()=>{
     if(pending)return
     const enabled=!state.enabled,request=revision
     pending=true;render()
     try{
       const reply=await api('focusGuard',{enabled})
       if(revision!==request)return
       const result=reply?.focusGuard??reply
       if(typeof result?.enabled==='boolean')update(result)
       else{
         const snapshot=await api('state')
         if(revision===request)update(snapshot.focusGuard)
       }
     }finally{pending=false;render()}
   })
   render()
 }
 return {update,mount,state:()=>state}
}
export function shell({$,root,screen,api,bind,desktop,animate,openTab,toast},data){
 const frame=$('.phone'),doc=screen.ownerDocument
 const node=doc.createElement('div')
 node.className='wall'
 node.innerHTML=horizon
 screen.prepend(node)
 const status=$('.status')
 const rotate=doc.createElement('button')
 rotate.id='rotate';rotate.title='切换屏幕 Ctrl + R'
 if(!desktop)status.querySelector('span').append(rotate)
 const scale=doc.createElement('button')
 scale.id='scale';scale.title='切换竖屏大小'
 scale.append($('#time'))
 status.prepend(scale)
 let shape=data.desktop?.shape||'portrait',size=data.desktop?.scale??1
 function apply(next,zoom=size){
   if([0,1,2].includes(zoom))size=zoom
   if(!modes.includes(next))return
   shape=next
   frame.dataset.shape=next;frame.dataset.size=size
   const upcoming=labels[(modes.indexOf(next)+1)%3]
   rotate.textContent=upcoming;rotate.setAttribute('aria-label','切到'+upcoming)
   scale.setAttribute('aria-label','当前'+sizes[size]+'，切换到'+sizes[(size+1)%3])
   scale.disabled=shape!=='portrait'
 }
 function change(next){
   const previous=shape
   apply(next)
   if(previous!==next)animate(screen,[{opacity:.78,transform:'scale(.97)'},{opacity:1,transform:'none'}],200)
   if(desktop)void api('window',{command:next}).catch(e=>toast(e.message))
 }
 function cycle(){change(modes[(modes.indexOf(shape)+1)%3])}
 bind(rotate,cycle)
 bind(scale,()=>{
   size=(size+1)%3;apply(shape);toast(sizes[size],950)
   if(desktop)return api('window',{command:'scale'})
 })
 bind('.gesture',()=>openTab('home'))
 root.addEventListener('keydown',event=>{
   if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='r'){
     event.preventDefault();cycle()
   }
   if(event.key==='Escape'&&!$('.curtain,input:focus,textarea:focus,dialog[open]'))void openTab('home')
 })
 bind('#float',()=>doc.body.classList.toggle('focusPhone'))
 apply(shape)
 return {change,cycle,apply,shape:()=>shape}
}
