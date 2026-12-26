import bundle from './panel.js'
const events=new EventSource('/api/events')
const root=document.querySelector('main')
const controller=new AbortController()
window.addEventListener('pagehide',()=>{events.close();controller.abort()},{once:true})
await bundle.panels.phone.mount({root,signal:controller.signal,
  stream({message}){events.onmessage=e=>message(e.data)},
  async invoke(method,args){
    const res=await fetch('/api/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(args[0])})
    if(!res.ok)throw Error('模拟原生面板暂不可用')
    return res.json()
  }
})
