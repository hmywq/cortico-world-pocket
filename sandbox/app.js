import {mountPhone} from '/phone.js'
import {mountStage} from './stage.js'
const $=selector=>document.querySelector(selector)
// This observer runs only inside the isolated lab. No polling, no screen capture.
const metrics={poll:0,shots:0,errors:[]}
const count=name=>{$('#'+name).textContent=String(++metrics[name])}
$('#poll').textContent=$('#shots').textContent='0'
const nativeInterval=window.setInterval
window.setInterval=(...args)=>{count('poll');return nativeInterval(...args)}
if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:()=>{
  count('shots');return Promise.reject(Error('手机不支持屏幕捕获'))
}})
for(const event of ['error','unhandledrejection'])window.addEventListener(event,e=>metrics.errors.push(String(e.message||e.reason)))
window.pocketMetrics=metrics
const detached=new URLSearchParams(location.search).has('detail')
document.body.classList.toggle('detached',detached)
async function api(method,arg={}){
 const response=await fetch('/api/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(arg)})
 const data=await response.json()
 if(!response.ok)throw Error(data.error||'请求失败')
 return data
}
$('#verifyWindow').onclick=async()=>{
  try{
    const {standalone,desktop:d,phone}=await api('state')
    const info=d?'手机 '+d.pid+' · WebView2 '+d.browser+' · '+(d.folded?'贴边':d.ready?'已就绪':'启动中')
      :phone.phase==='rest'?'已收起 · 无小窗进程':'未打开独立小窗'
    $('#runtime').textContent=(standalone?'独立模式':'桌宠联动')+' · '+info
  }catch{$('#runtime').textContent='无法核对小窗'}
}
let stage
async function init(){
  const tab=new URLSearchParams(location.search).get('app')
  const ui=await mountPhone(document,api,{lab:true,detached,tab,icons:()=>window.lucide?.createIcons(),
    onState:()=>stage?.update(),listen:handler=>{
      const events=new EventSource('/api/events')
      events.onopen=()=>{$('#connected').textContent='本地沙盒 · 已连接'}
      events.onerror=()=>{$('#connected').textContent='连接中断'}
      events.onmessage=e=>handler(JSON.parse(e.data))
      window.addEventListener('pagehide',()=>events.close(),{once:true})
    }})
  if(!detached){
    stage=await mountStage(api,ui.state,msg=>{$('#cue').hidden=false;$('#cue').textContent=msg})
    ui.refresh()
  }
}
init().catch(err=>{$('#cue').textContent='加载失败 · '+err.message;console.error(err)})
