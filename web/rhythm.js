export async function rhythmView(ui,back){
 const {api,scene,bind,$,toast,icon}=ui
 const settings=await api('rhythm')
 if(!$('#visits'))return
 const hour=n=>String(n).padStart(2,'0')+':00'
 const times=Array.from({length:24},(_,i)=>i)
 function toggle(key,title,sub){
   return '<label><span><b>'+title+'</b><small>'+sub+'</small></span><input type="checkbox" name="'+key+'" '+(settings[key]?'checked':'')+'></label>'
 }
 function menu(key,title,values,fmt){
   return '<label><b>'+title+'</b><select name="'+key+'">'+[...new Set([...values,settings[key]])].sort((a,b)=>a-b)
    .map(n=>'<option value="'+n+'" '+(settings[key]===n?'selected':'')+'>'+fmt(n)+'</option>').join('')+'</select></label>'
 }
 const minutes=n=>n+' 分钟'
 scene('主动逛手机','<form class="visits"><div class="visitHero">'+icon('moon')+'<div><b>有空再逛</b><small>手机收起、桌宠空闲时才会打开</small></div></div>'+
    '<section>'+toggle('enabled','主动逛手机','关闭时停止计时')+toggle('quiet','立即勿扰','保留设置，暂停所有主动动作')+'</section>'+
    '<section>'+menu('interval','每次至少间隔',[15,30,60,90,120,180,360],minutes)+menu('idle','空闲满',[5,10,15,30,60,120],minutes)+
    '<div class="visitHours">'+menu('start','夜间勿扰',times,hour)+menu('end','至',times,hour)+'</div></section>'+
    '<section>'+toggle('qq','看 QQ','只看不回，隐私开启时跳过')+toggle('cinema','逛小电视','浏览放映室，不自动开启陪看')+
    toggle('video','看公开视频','仅静音播放已收藏的 B 站视频')+toggle('reels','口袋刷刷','静音看本地视频，最多 3 条或 30 秒')+'</section>'+
    '<small>北京时间 · 起止相同取消夜间时段。录屏保护期间暂停。</small>'+
    '<div class="row"><button type="button" id="visitBack">返回设置</button><button class="primary">保存节律</button></div></form>')
 bind('#visitBack',back)
 const form=$('.visits')
 form.onsubmit=async e=>{
   e.preventDefault()
   const value={}
   for(const el of form.elements)if(el.name)value[el.name]=el.type==='checkbox'?el.checked:Number(el.value)
   if(!value.qq&&!value.cinema&&!value.video&&!value.reels)return toast('至少选择一种活动，也可以关闭主动逛手机')
   try{await api('rhythm',{value});toast(value.quiet?'已开启勿扰':value.enabled?'节律已保存':'主动逛手机已关闭')}
   catch{toast('请核对节律设置')}
 }
}
