const names={gomoku:'五子棋',four:'四子棋'}
const rules={gomoku:'横竖斜任意五子相连即胜',four:'点一列落子，先连成四个获胜'}
function artwork(game){
 const four=game==='four'
 const pieces=four?'00000001012021222111':'0100002010001020020100000'
 return '<span class="gameArt '+game+'" aria-hidden="true">'+[...pieces].map(n=>'<i data-piece="'+n+'"></i>').join('')+'</span>'
}

export function arcadeView(ui){
 const {$,api,view,bind,scene,icon,esc,toast,current}=ui
 let key,selected='gomoku',request=0,lastState=''
 const active=()=>key!=null&&current(key)
 async function perform(op,args={}){
   const round=++request
   try{
     const state=await api('arcade',{op,...args})
     if(!active()||round!==request||op==='act'&&state.seat===2&&state.board?.version===args.version)return
     const signature=JSON.stringify(state)
     if(op==='state'&&signature===lastState)return
     lastState=signature;render(state)
   }catch(err){
     if(!active())return
     if(op==='join'||op==='stage')toast(op==='join'?'配对未完成，请核对两分钟内的新码':'请先连接舞台，再依次点主位、副位')
     else if(op==='act'){toast('回合已更新，请看最新棋盘');await perform('state')}
     else if(op==='pick'){toast(err?.message||'落子失败，正在刷新棋盘');await perform('state')}
     else toast('暂时无法开局，请回大厅重试')
   }
 }
 function lobby(d={}){
   const cards=Object.keys(names).map(id=>'<article class="gameCover '+id+'">'+artwork(id)+
     '<div><small>'+(id==='four'?'07 × 06　重力棋盘':'11 × 11　自由落子')+'</small><h3>'+names[id]+'</h3><p>'+rules[id]+'</p>'+
     '<button data-solo="'+id+'">单机开局</button><button data-versus="'+id+'">和她下</button><button data-host="'+id+'">联机</button></div></article>').join('')
   const minis=(d.games||[]).map((x,i)=>'<button class="miniCard glass" data-mini="'+i+'"><strong>'+esc(x.name)+'</strong><small>'+esc(x.help)+'</small></button>').join('')
   scene('口袋游乐厅','<section class="arcade">'+(minis?'<div class="arcadeShelf"><strong>休闲小游戏</strong><div class="miniCards">'+minis+'</div></div>':'')+cards+
    '<section class="pairing glass"><strong>'+icon('smartphone')+' 加入伙伴的对局</strong>'+
    '<div class="row"><input id="joinCode" type="password" autocomplete="off" spellcheck="false" aria-label="一次性配对码" maxlength="48" placeholder="粘贴一次性配对码"><button class="primary" id="join">加入</button></div>'+
    '<button id="arcadeStage">'+icon('sparkles')+' 双宠舞台自动配对</button><small>两台手机须在同一台电脑上。舞台配对先点主位，再点副位。</small></section></section>',0)
   for(const el of view.querySelectorAll('[data-mini]'))bind(el,()=>perform('mini',{game:d.games[el.dataset.mini].id}))
   for(const el of view.querySelectorAll('[data-solo]'))bind(el,()=>perform('solo',{game:el.dataset.solo}))
   for(const el of view.querySelectorAll('[data-versus]'))bind(el,()=>perform('versus',{game:el.dataset.versus}))
   for(const el of view.querySelectorAll('[data-host]'))bind(el,()=>host(el.dataset.host))
   bind('#join',()=>{
     const code=$('#joinCode').value.trim()
     if(!code)return toast('请先粘贴伙伴的配对码')
     $('#joinCode').value=''
     return perform('join',{code})
   })
   bind('#arcadeStage',()=>host(selected,true))
 }
 function host(game,stage=false){
   selected=game;lastState=''
   scene('联机对战','<section class="pairing glass"><strong>'+icon('link')+(stage?' 舞台自动配对':' 邀请另一台手机')+'</strong>'+
    '<div class="shelves">'+Object.entries(names).map(([id,label])=>'<button data-choice="'+id+'" aria-pressed="'+(game===id)+'">'+label+'</button>').join('')+'</div>'+
    '<p>'+(stage?'主位选择棋局并等候，副位点击加入，棋局以主位为准。':'开局后，把一次性配对码粘贴到另一台手机的游乐厅。')+'</p>'+
    '<button id="createRoom" class="primary">'+icon('gamepad-2')+(stage?' 按舞台席位连接':' 生成配对码')+'</button>'+
    '<button id="lobby">返回大厅</button></section>')
   for(const el of view.querySelectorAll('[data-choice]'))bind(el,()=>host(el.dataset.choice,stage))
   bind('#createRoom',()=>perform(stage?'stage':'host',{game}))
   bind('#lobby',()=>perform('state'))
 }
 function waiting(d){
   scene('口袋游乐厅','<div class="pairing glass"><strong>'+icon('link')+' '+(names[d.choice]||'正在加入')+' · 等待伙伴</strong>'+
    (d.code?'<small>仅本机 · 两分钟内有效，只能使用一次</small><input type="password" readonly id="roomCode" aria-label="配对码" value="'+esc(d.code)+'">'+
     '<button id="selectCode">选中配对码，按 Ctrl + C 复制</button>':'<p>请在舞台副位的手机中选择自动配对。</p>')+
    '<button id="leaveRoom">取消配对</button></div>',0)
   bind('#selectCode',()=>{
     const code=$('#roomCode')
     code.type='text';code.select()
     code.onblur=()=>{code.type='password'}
   })
   bind('#leaveRoom',()=>perform('leave'))
 }
 function game(d){
   const {board:b,seat,mode,session}=d
   const lost=mode==='lost',solo=mode==='solo',done=b.result!==undefined,turn=b.turn===seat
   const partner=mode==='versus'?'桌宠':solo?'本机棋手':'伙伴'
   const self=d.petSolo?'她':'你'
   const result=b.result===0?'平局':b.result===seat?self+'赢了':self+'输了'
   const message=done?result+(b.resigned?' · '+(b.resigned===seat?self:partner)+'认输':''):lost?'连接已断开':turn?'轮到'+self+'了':partner+'思考中'
   const status=lost?'已保留棋盘，可回大厅开单机局':done?b.again===seat?'已邀请，等伙伴同意':b.again?'伙伴想再来一局':'本局已记入今日足迹':rules[b.game]
   const four=b.game==='four',cols=b.width
   function cell(n,i){
     const row=Math.floor(i/cols),col=i%cols
     const piece=n===0?'空位':n===seat?self+'的棋子':partner+'的棋子'
     const disabled=lost||done||!turn||(four?b.cells[col]:n)
     const label=four?'投到第 '+(col+1)+' 列':(row+1)+' 行 '+(col+1)+' 列，'+piece
     return '<button class="point'+(i===b.last?' last':'')+(b.line.includes(i)?' winner':'')+'" data-cell="'+(four?col:i)+'" data-piece="'+n+'" aria-label="'+label+'" '+
       (disabled?'disabled ':'')+(four&&row?'tabindex="-1" ':'')+'style="--fall:'+((row+1)*100)+'%"></button>'
   }
   const back=lost||done?'回大厅':'离开'
   const scroll=view.scrollTop
   const previous=$('.match')?.dataset.version
   scene(names[b.game],'<section class="match '+b.game+'" data-version="'+b.version+'">'+
    '<div class="scoreline"><span><i data-piece="'+seat+'"></i>'+self+'</span><small>'+(solo?'单机':'双人')+' · 第 '+b.round+' 局</small><span>'+partner+' <i data-piece="'+(3-seat)+'"></i></span></div>'+
    '<div class="board" role="group" aria-label="'+names[b.game]+'棋盘" style="--cols:'+cols+'">'+b.cells.map(cell).join('')+'</div>'+
    '<div class="matchInfo" aria-live="polite"><div><strong>'+message+'</strong><small>'+status+'</small></div><span>'+b.moves+' 手</span></div>'+
    '<div class="matchActions"><button id="leaveRoom">'+icon('arrow-left')+back+'</button>'+
     (lost?'<button class="primary" id="soloAfter">改玩单机</button>':done?'<button class="primary" id="again" '+(b.again===seat?'disabled':'')+'>'+icon('rotate-ccw')+' 再来一局</button>':'<button id="resign">认输</button>')+'</div></section>',0)
   if(previous)view.scrollTop=scroll
   const act=action=>perform('act',{session,version:b.version,action})
   const board=$('.board')
   board.onclick=e=>{
     const point=e.target.closest('[data-cell]')
     if(!point||point.disabled||board.inert)return
     board.inert=true
     void act({op:'move',cell:Number(point.dataset.cell)})
   }
   if(previous&&Number(previous)!==b.version&&!done){
     const last=$('.point.last')
     if(last)ui.animate(last,four?[{transform:'translateY(-'+last.style.getPropertyValue('--fall')+')'},{transform:'none'}]:[{transform:'scale(1.17)'},{transform:'none'}],four?240:130)
   }
   const confirmStep=(el,label,run)=>{
     if(el.dataset.armed)return run()
     el.dataset.armed='yes';el.textContent=label
   }
   bind('#again',()=>act({op:'again'}))
   bind('#resign',e=>confirmStep(e.currentTarget,'确认认输',()=>act({op:'resign'})))
   bind('#leaveRoom',e=>done||lost?perform('leave'):confirmStep(e.currentTarget,'离开不计分',()=>perform('leave')))
   bind('#soloAfter',async()=>{await perform('leave');if(active())await perform('solo',{game:b.game})})
 }
 function render(d){
   if(d.mini){
     const m=d.mini
     const cells=m.cells.map((s,i)=>'<button data-tile="'+i+'" aria-label="第 '+(i+1)+' 格 '+esc(s||'待选')+'" '+(m.result||m.disabled?.includes(i)?'disabled':'')+'>'+esc(s||(m.id==='pairs'?'✦':''))+'</button>').join('')
     scene(m.name,'<section class="match"><b>'+esc(m.help)+'</b><div class="miniGrid" style="--cols:'+m.columns+'">'+cells+'</div><strong>'+
       (m.result?'本局'+m.result+' · 已记入足迹':esc(m.status))+'</strong><div class="row"><button id="miniExit">回大厅</button>'+
       (m.result?'<button class="primary" id="miniAgain">再来一局</button>':'')+'</div></section>')
     for(const el of view.querySelectorAll('[data-tile]'))bind(el,()=>perform('pick',{cell:Number(el.dataset.tile),session:m.session,version:m.version}))
     bind('#miniExit',()=>perform('leave'));bind('#miniAgain',()=>perform('replay'))
   }else if(d.board)game(d)
   else if(d.mode==='waiting')waiting(d)
   else{
     lobby(d)
     if(d.mode==='lost'){toast('配对过期或伙伴已离线');void perform('leave')}
   }
 }
 return {open:async k=>{key=k;lastState='';await perform('state')},event:e=>{if(e.type==='arcade'&&active())void perform('state')}}
}
