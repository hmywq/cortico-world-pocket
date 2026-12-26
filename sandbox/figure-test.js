// Exercise the original API 2 frame from the installed SDK without launching either desktop pet.
const names=['xingli-pocket','kitten-pocket']
const slots=[]
for(const name of names){
 const base=location.origin+'/packs/'+name+'/'
 const section=document.createElement('section')
 const status=document.createElement('p')
 const frame=document.createElement('iframe')
 frame.sandbox='allow-scripts'
 section.append(name==='xingli-pocket'?'星璃 · 专属骨骼':'官方小猫 · 通用气泡',frame,status)
 document.querySelector('main').append(section)
 try{
   const manifest=await (await fetch(base+'figure.json')).json()
   const model=await (await fetch(base+manifest.model)).json()
   const send=m=>frame.contentWindow.postMessage(m,'*')
   let ready=false,until=0,task=0,count=0
   function tick(){
     task=0
     if(!ready)return
     send({t:'tick',dt:1/30,draw:true})
     if(performance.now()<until)task=setTimeout(tick,34)
   }
   function wake(ms){until=performance.now()+ms;if(!task)tick()}
   addEventListener('message',e=>{
     if(e.source!==frame.contentWindow||e.origin!=='null')return
     const m=e.data
     if(m.t==='loaded')send({t:'init',entry:base+manifest.entry,export:manifest.export,base,model,language:'zh',theme:'light',
       scheme:manifest.presets[0].id,start:{x:210,facing:1,skin:{}},bounds:{W:420,H:370,floorY:345,S:1.14}})
     if(m.t==='ready'){
       ready=true;status.dataset.words=JSON.stringify(m.words?.filter(w=>w.startsWith('pocket')))
       send({t:'set',state:{roam:'off'}});wake(350)
     }
     if(m.t==='error'){ready=false;status.textContent=m.message}
     if(m.t==='frame'&&m.layout?.box?.h>0){status.textContent='API 2 · '+m.layout.mode+' · '+(++count)+' 帧';status.dataset.ready='true'}
   })
   frame.src='/frame/'+name
   slots.push((word)=>{
     if(word==='alarm'){send({t:'set',state:{status:null}});send({t:'set',state:{status:'alarm'}})}
     else send({t:'do',word})
     wake(word==='pocketoff'?380:6200)
   })
 }catch{status.textContent='未生成伴随包，请先运行 pack:figure'}
}
for(const [id,word] of [['show','pocket'],['alarm','alarm'],['close','pocketoff']])
 document.getElementById(id).onclick=()=>slots.forEach(s=>s(word))
