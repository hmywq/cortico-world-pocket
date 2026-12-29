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
    '<section>'+toggle('enabled','主动逛手机','推荐空闲 10 分钟，每小时至多一次')+toggle('quiet','立即勿扰','保留设置，暂停所有主动动作')+'</section>'+
    '<section>'+menu('interval','每次至少间隔',[15,30,60,90,120,180,360],minutes)+menu('idle','空闲满',[5,10,15,30,60,120],minutes)+
    '<div class="visitHours">'+menu('start','夜间勿扰',times,hour)+menu('end','至',times,hour)+'</div></section>'+
    '<section>'+toggle('qq','看 QQ','只看不回，隐私开启时跳过')+toggle('cinema','逛小电视','只逛放映室，不自动播放')+
    toggle('games','玩一局棋','按兴趣挑五子棋或四子棋')+toggle('music','听喜欢的歌','会出声，先选歌单与收藏')+
    toggle('discover','探索新歌','听歌时用偏好词向网易云搜歌')+
    toggle('video','逛 B 站','从偏好、收藏或精选开始')+toggle('reels','竖屏开刷','最多 3 条或 30 秒，默认静音')+
    toggle('share','轻吐槽与分享','每 45 分钟至多一次，可能调用模型')+'</section>'+
    '<small>她在看时低频发送画面，安静挂播不采样。北京时间 · 起止相同取消夜间时段。录屏保护期间暂停。</small>'+
    '<div class="row"><button type="button" id="visitBack">返回设置</button><button class="primary">保存节律</button></div></form>')
 bind('#visitBack',back)
 const form=$('.visits')
 for(const key of ['enabled','quiet','share'])form.elements[key].onchange=()=>form.requestSubmit()
 form.onsubmit=async e=>{
   e.preventDefault()
   const value={}
   for(const el of form.elements)if(el.name)value[el.name]=el.type==='checkbox'?el.checked:Number(el.value)
   if(value.enabled&&!value.games&&!value.music&&!value.qq&&!value.cinema&&!value.video&&!value.reels)return toast('至少选择一种活动，也可以关闭主动逛手机')
   try{await api('rhythm',{value});toast(value.quiet?'已开启勿扰':value.enabled?'节律已保存':'主动逛手机已关闭')}
   catch{toast('请核对节律设置')}
 }
}
