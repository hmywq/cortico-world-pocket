export async function loadImage(img,file,api){
 try{
   const data=await api('sticker-picture',{file})
   if(img.isConnected&&/^data:image\/(png|jpeg|gif|webp);base64,/.test(data))img.src=data
 }catch{if(img.isConnected)img.alt='暂不可用'}
}
