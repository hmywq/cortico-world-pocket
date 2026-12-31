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
 scene('闲时灵感','<form class="visits"><div class="visitHero">'+icon('moon')+'<div><b>有空再逛</b><small>只给一个小念头，掏不掏手机由它自己选</small></div></div>'+
    '<section>'+toggle('enabled','闲时灵感','空闲后顺带提醒，不单独唤醒桌宠')+toggle('quiet','立即勿扰','保留设置，暂停灵感和自动弹窗')+'</section>'+
    '<section>'+menu('interval','最短间隔',[15,30,60,90,120,180,360],minutes)+menu('idle','空闲满',[5,10,15,30,60,120],minutes)+
    '<div class="visitHours">'+menu('start','夜间勿扰',times,hour)+menu('end','至',times,hour)+'</div></section>'+
    '<section>'+toggle('qq','看 QQ','有未读时才提示，隐私开启时跳过')+toggle('cinema','逛小电视','可以去片库选片')+
    toggle('games','玩一局棋','优先提起喜欢的棋类')+toggle('music','听喜欢的歌','只建议听歌，不会自动播放')+
    toggle('discover','探索新歌','也可以建议找新歌，不自动搜索')+
    toggle('video','逛 B 站','想看时再选感兴趣的视频')+toggle('reels','竖屏短片','想刷时再打开短片')+
    toggle('share','轻吐槽与分享','每 45 分钟至多一次，可能调用模型')+'</section>'+
    '<small>忙碌时跳过，不补弹。北京时间 · 起止相同取消夜间时段。录屏保护期间暂停。</small>'+
    '<div class="row"><button type="button" id="visitBack">返回设置</button><button class="primary">保存设置</button></div></form>')
 bind('#visitBack',back)
 const form=$('.visits')
 for(const key of ['enabled','quiet','share'])form.elements[key].onchange=()=>form.requestSubmit()
 form.onsubmit=async e=>{
   e.preventDefault()
   const value={}
   for(const el of form.elements)if(el.name)value[el.name]=el.type==='checkbox'?el.checked:Number(el.value)
   if(value.enabled&&!value.games&&!value.music&&!value.qq&&!value.cinema&&!value.video&&!value.reels)return toast('至少选择一种活动，也可以关闭闲时灵感')
   try{await api('rhythm',{value});toast(value.quiet?'已开启勿扰':value.enabled?'灵感已保存':'闲时灵感已关闭')}
   catch{toast('请核对灵感设置')}
 }
}
