export const modes={solo:'她在看',together:'一起看',quiet:'安静挂播'}
export const modePicker=mode=>'<select id="togetherFilm" aria-label="观看模式">'+Object.entries(modes)
 .map(([k,v])=>'<option value="'+k+'" '+(k===mode?'selected':'')+'>● '+v+'</option>').join('')+'</select>'
export function watchSelection($,call,toast){
 const el=$('#togetherFilm')
 if(!el)return
 let last=el.value
 el.onchange=async()=>{
   try{
     const d=await call('toggle',{mode:el.value})
     last=el.value=d.mode
   }catch{el.value=last;toast('请等画面开始，确认已关闭录屏保护并启用看图能力')}
 }
}
