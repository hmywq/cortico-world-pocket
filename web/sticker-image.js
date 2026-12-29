export async function loadImage(img,file,api){
 let data
 try{data=await api('sticker-picture',{file})}catch{}
 if(!img.isConnected)return
 if(typeof data==='string'&&/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(data))img.src=data
 else img.alt='暂不可用'
}
