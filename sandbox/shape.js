// Canvas 2D fallback for machines with hardware acceleration switched off.
// Project each sprite using the same parent pivots; keep the live face canvas.
export function canvasRig(canvas,model){
 const ctx=canvas.getContext('2d'),textures=new Map()
 const [left,top,right,bottom]=model.view
 function render(st){
   ctx.setTransform(1,0,0,1,0,0)
   ctx.clearRect(0,0,canvas.width,canvas.height)
   ctx.scale(canvas.width/(right-left),canvas.height/(bottom-top));ctx.translate(-left,-top)
   for(const part of [...model.parts].sort((a,b)=>(st.z?.[a.id]??a.z)-(st.z?.[b.id]??b.z))){
     const img=textures.get(part.tex),alpha=st.alpha?.[part.id]??part.alpha??1
     if(!img||alpha<=.001)continue
     const chain=[]
     for(let key=part.parent;key;key=model.deformers[key].parent)chain.unshift(key)
     ctx.save();ctx.globalAlpha=alpha
     for(const key of chain){
       const d=model.deformers[key],s=st[key]
       if(!s)continue
       if(d.kind==='rot'){
         const [x,y]=d.pivot
         ctx.translate(x+(s.tx||0),y+(s.ty||0));ctx.rotate((s.a||0)*Math.PI/180)
         ctx.scale(s.sx??s.s??1,s.sy??s.s??1);ctx.translate(-x,-y)
       }else if(s.fn){
         const [x,y,w,h]=part.box
         const [dx,dy]=s.fn(.5,.5,x+w/2,y+h/2)
         ctx.translate(dx,dy)
       }
     }
     const [a,b,c,d]=part.uvBox??[0,0,1,1]
     ctx.drawImage(img,img.width*a,img.height*b,img.width*(c-a),img.height*(d-b),...part.box)
     ctx.restore()
   }
 }
 return {render,upload:(key,img)=>textures.set(key,img),dispose:()=>textures.clear()}
}
