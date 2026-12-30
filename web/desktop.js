import {mount} from './panel.js'
const pipe=window.chrome.webview
let serial=0,receive
const pending=new Map()
pipe.addEventListener('message',({data:e})=>{
  if(Number.isInteger(e.id)){
    const p=pending.get(e.id)
    if(p){pending.delete(e.id);e.error?p.reject(Error(e.error)):p.resolve(e.value)}
  }else receive?.(JSON.stringify(e))
})
const invoke=(method,[arg={}]=[])=>new Promise((resolve,reject)=>{
  const id=++serial
  pending.set(id,{resolve,reject})
  try{pipe.postMessage({id,method,arg})}catch(e){pending.delete(id);reject(e)}
})
let last=0
for(const name of ['pointerdown','keydown','wheel','input'])addEventListener(name,()=>{
  const now=Date.now()
  if(now-last>700){last=now;pipe.postMessage({type:'user-touch'})}
},{passive:true})
mount({desktop:true,root:document.querySelector('main'),invoke,stream:({message})=>{receive=message}})
  .then(()=>pipe.postMessage({type:'painted'}))
  .catch(()=>{document.querySelector('main').textContent='手机暂未连接，请收起后重新打开。'})
