import {estimateTokens} from './surf/snapshots.ts'
import {safeTitle} from './footprint.ts'
import {pageGuide} from './guide.ts'
import type {Args,Payload,PocketSession} from './session.ts'

export const menuCap=200

export function backgroundQuiet(session:PocketSession){
  return session.desktop?.focusGuard?.quiet===true
}

const appSummary:Record<string,string>={
  home:'手机桌面',clock:'闹钟页',notes:'便签页',memory:'原生记忆入口',stickers:'表情包页',album:'相册页',
  footprint:'活动足迹',store:'应用商店',about:'手机设置'
}

// Preserve all command names. The browser has the longest argument list.
const short:Record<string,string>={
  go:'url',snapshot:'',type:'id q',swipe:'direction?',bili:'q',search:'q',page:'url/pageRef',
  comments:'bvid',subtitles:'bvid',play:'bvid',watch:'当前帧',cowatch:'on=false',bookmark:'do:save/remove/list/open',
  cinema:'do:reels q? / search q / list / play id|bvid / shape mode / next prev / history books dates',
  song:'do:search q source?=auto|netease|bili|local / play|favorite bvid / create name / list / playlist / mode / pause resume next prev stop',
  arcade:'do:games / solo game=three|pairs|gomoku|four / versus game / state / move cell version? / resign again leave'
}
function compactActions(actions:unknown){
  if(!actions||typeof actions!=='object')return actions
  if(Array.isArray(actions))return actions.map(({op,input})=>input?{op,input:'q'}:{op})
  return Object.fromEntries(Object.entries(actions).map(([op,help])=>[op,short[op]??help]))
}

function summary(s:PocketSession,screen:Payload){
  const quiet=backgroundQuiet(s)?'后台静音 · ':''
  const title=(value?:string)=>{
    if(s.ctx.cfg.hidePrivate||!value)return ''
    const name=[...safeTitle(value)].slice(0,24).join('')
    return name?'《'+name+'》':''
  }
  if(screen.phase==='rest')return quiet+'手机已收起'
  switch(screen.app){
    case 'browser':return quiet+(screen.video?'当前视频'+title((screen.video as {title?:string}).title):s.desktop?.webOpen?'正在浏览网页':'公开资料浏览器')
    case 'cinema':return quiet+(s.cinema.activeKey?'当前影片'+title(s.cinema.title):'选片页')
    case 'music':{
      const music=s.music?.state()
      const status=music?.status
      const label=status==='playing'?'正在听歌':status==='paused'?'音乐已暂停':status==='loading'?'准备播放音乐':'选歌页'
      return quiet+label+title(music?.track?.title)
    }
    case 'qq':return quiet+(s.inbox.privacy?'QQ 未读已隐藏':'QQ 消息页')
    case 'study':return quiet+(s.companion.busy?s.companion.paused?'专注已暂停':'正在专注':'书房待机')
    case 'arcade':return quiet+(s.arcade.activity||s.games.state()?'已有对局':'选游戏页')
    default:return quiet+(appSummary[String(screen.app)]??(screen.title?String(screen.title):'应用页面'))
  }
}

export function appPage(s:PocketSession,offset=0,screen?:Payload){
  const {core,extra}=s.apps.menu()
  const list=[...core,...extra]
  const apps:string[]=[]
  const next=(value:number)=>({op:'apps',args:{offset:value}})
  const base:Payload=screen?{...pageGuide(s,String(screen.app??'home')),...screen,summary:summary(s,screen),switch:'open app=home 回主屏，或换下列 id'}:{ok:true}
  function fits(page:string[],i:number){
    const more=i<list.length?{next:next(i)}:{}
    return estimateTokens(JSON.stringify({...base,apps:page,...more}))<=menuCap
  }
  if(screen&&!fits(core,core.length)){
    base.actions=compactActions(base.actions)
    if(!fits(core,core.length))delete base.text
    if(!fits(core,core.length)&&base.video){
      const {title,bvid,page,paused,currentTime}=base.video as Payload
      base.video={title,bvid,page,paused,currentTime}
    }
    if(!fits(core,core.length))base.switch='open app=home 或应用id'
    if(!fits(core.slice(0,1),1)&&base.actions&&!Array.isArray(base.actions)){
      base.actions=Object.fromEntries(Object.keys(base.actions).map(key=>[key,short[key]??'']))
    }
  }
  // Reserve the exact cursor before adding each item, including the last built-in.
  for(let i=offset;i<list.length;i++){
    if(!fits([...apps,list[i]],i+1))return {...base,apps,next:next(i)}
    apps.push(list[i])
  }
  return {...base,apps}
}

const emptyHints:Record<string,string>={
  apps:'本页没有应用，可从第一页查看已安装应用',
  photos:'相册暂无照片。播放时用 capture 抓拍，或请主人导入',
  alarms:'暂无闹钟，可用原生闹钟工具设置',
  bookmark:'暂无书签。打开网页后用 bookmark 传 do=save 收藏',
  library:'商店本页没有应用，可从第一页查看',
  organizer:'此便签暂无可显示的历史版本',
  footprint:'这段时间暂无可显示的活动记录',
  notes:'暂无便签。用 save 传 text、rev 和 requestId 新建',
  pick:'没有匹配的表情，可换个词或不带条件试试',
  sticker_info:'暂无可用表情，可请主人导入',
  search:'暂无搜索结果，可换个关键词或来源',
  bili:'暂无视频结果，可换个关键词',
  comments:'当前没有可显示的评论',
  subtitles:'当前没有可显示的字幕'
}
const cinemaHints:Record<string,string>={
  list:'本地片库为空。用 cinema 传 args={"do":"reels","source":"featured"} 刷 B 站，或 {"do":"search","q":"猫咪"} 搜片',history:'暂无观影记录',
  books:'暂无影片书签',dates:'暂无约片提醒',search:'暂无影片结果，可换个关键词'
}

export function explainEmpty(result:Payload,args:Args,cap:number){
  if(result.ok!==true)return result
  const empty=['items','apps','elements','emotions','music','album'].filter(key=>
    Array.isArray(result[key])&&result[key].length===0)
  if(!empty.length){
    if(args.kind==='bookmark'&&args.do==='list'&&Array.isArray(result.items)&&
      result.items.length===1&&result.items[0]?.id===0&&!result.next)
      return {...result,hint:'只有内置入口。打开网页后用 bookmark 传 do=save 收藏'}
    return result
  }
  const kind=String(args.kind??'')
  const existing=typeof result.hint==='string'?result.hint:''
  const query=typeof args.q==='string'&&args.q.length>0
  let hint:string|undefined
  if(result.hidden===true||result.masked===true)hint='录屏保护已开启，列表已隐藏'
  else if(kind==='pick'&&existing)hint=existing
  else if(typeof args.offset==='number'&&args.offset>0&&result.total!==0)hint='本页没有条目，可从第一页查看'
  else if(kind==='cinema')hint=cinemaHints[String(args.do)]
  else if(kind==='notes'&&(query||args.archived))hint='没有符合条件的便签，可调整筛选'
  else if(kind==='song'){
    if(args.do==='search')hint=existing||'未找到可显示的歌曲，可换个词或来源'
    else if(args.from==='local')hint='没有可显示的本地音乐'
    else if(args.list)hint='此歌单没有可显示的歌曲，可用 add 加歌'
    else hint='收藏暂无歌曲。用 song 传 args={"do":"search","q":"歌名"} 搜歌'
  }else if(empty.includes('elements'))hint='当前没有可操作的页面元素'
  else hint=emptyHints[kind]
  const example=kind==='cinema'&&args.do==='list'?{op:'cinema',args:{do:'search',q:'雪山'}}:
    kind==='song'?{op:'song',args:{do:'search',q:'晴天',...(args.source==='bili'?{source:'netease'}:{})}}:undefined
  const explained={...result,hint:hint??(existing||'当前没有可显示的条目'),...(example?{example}:{})}
  if(estimateTokens(JSON.stringify(explained))<=cap)return explained
  const {lists,...compact}=explained as Payload
  if(estimateTokens(JSON.stringify({...compact,more:true}))<=cap)return {...compact,more:true}
  return {ok:true,...Object.fromEntries(empty.map(key=>[key,[]])),hint:explained.hint,more:true}
}
