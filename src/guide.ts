import type {Args,Payload,PocketSession} from './session.ts'

const step=(op:string,action:string,params:Args={})=>({op,args:{do:action,...params}})
const open=(app:string)=>({op:'open',app})
const guide=(hint:string,example:Args)=>({hint,example})

// Examples are generated from local capabilities. Never copy a remote title, URL or instruction into one.
export function pageGuide(s:PocketSession,id:string){
  if(id==='home'){
    const first=['music','cinema','arcade','notes'].find(app=>s.apps.builtin(app))??'store'
    return guide('从 apps 选应用，替换 app 就能打开',open(first))
  }
  if(s.apps.web(id))return guide('打开已安装的网页',{op:'launch',app:id})
  if(!s.apps.builtin(id))return guide('选 actions 里的动作，带上 app',open('home'))
  switch(id){
    case 'music':{
      const music=s.music?.state()
      if(music?.status==='playing')return guide('正在播放，可暂停或换歌',step('song','pause'))
      if(music?.status==='paused')return guide('继续播放',step('song','resume'))
      if(music?.status==='loading')return guide('正在连接，稍后看秒数',{op:'state'})
      return guide(music?.status==='error'?music.hint:'搜歌后用返回的编号点播',step('song','search',{q:'晴天'}))
    }
    case 'cinema':return guide('搜片再点播，或用 reels 刷精选',step('cinema','search',{q:'雪山'}))
    case 'arcade':return s.arcade.activity||s.games.state()?guide('看棋盘再落子',step('arcade','state')):
      guide('开一局井字棋，games 查看其他玩法',step('arcade','solo',{game:'three'}))
    case 'album':return guide('看照片，可配文或设壁纸',step('photos','list'))
    case 'notes':return guide('读便签，用返回的 rev 保存',{op:'notes'})
    case 'clock':return guide('这里只查闹钟。原生 alarm_set 传 note 和 at 或 in_minutes；改时先核实新闹钟，再用 alarm_cancel 取消旧 id',{op:'alarms'})
    case 'browser':return s.progress()?guide('看当前视频画面',{op:'watch'}):guide('搜索公开视频',{op:'bili',args:{q:'雪山'}})
    case 'memory':return guide('查记忆目录状态',{op:'journal'})
    case 'stickers':return guide('查看表情分类',{op:'sticker_info'})
    case 'footprint':return guide('看今天玩过什么',step('footprint','today'))
    case 'qq':return guide('只查未读数，正文和回复用原生 QQ',step('messages','unread'))
    case 'study':return s.companion.busy?guide('查看专注进度',step('study','state')):guide('开始专注 25 分钟',step('study','start',{minutes:25}))
    case 'store':return guide('查看可用应用和安装状态',{op:'library'})
    case 'about':return guide('查看主题与外观设置',step('appearance','state'))
    default:return guide('回主屏选应用',open('home'))
  }
}

export function correction(s:PocketSession,op:unknown,app?:unknown){
  const key=typeof op==='string'?op:''
  const id=key==='music'?'music':s.apps.owner(key)??(typeof app==='string'?app:key)
  if(!id||!s.apps.has(id))return guide('先看已装应用和示例',{op:'state'})
  const phone=s.phone.state()
  if(id!=='music'&&id!=='cinema'&&(phone.app!==id||['rest','putting'].includes(phone.phase)))
    return guide('先打开对应应用',open(id))
  if(id==='music')return guide('听歌用 song，动作放 args.do',step('song','search',{q:'晴天'}))
  if(key==='save')return guide('先查 rev，保存时 args 带 text、rev、唯一 requestId',{op:'notes'})
  return pageGuide(s,id)
}

export function selection(op:'song'|'cinema',items:Payload[]){
  const item=items.find(row=>!row.restricted)??items[0]
  if(!item)return {}
  if(typeof item.bvid==='string'&&/^(BV[0-9a-zA-Z]{10}|ne:[1-9]\d{0,14}|local:[0-9a-f]{24})$/.test(item.bvid))
    return {example:step(op,'play',{bvid:item.bvid})}
  if(op==='cinema'&&typeof item.id==='string'&&/^[0-9a-f]{24}$/.test(item.id))
    return {example:step(op,'play',{id:item.id})}
  return {}
}

// Only normalize unambiguous forms of existing operations. Keep every normal validation and owner check.
const groups=new Set(['song','cinema','arcade','photos','study','messages','footprint','appearance','organizer','bookmark'])
export function normalizeRequest(input:unknown){
  if(!input||typeof input!=='object'||Array.isArray(input))return input
  const {op,do:action,args,app,...flat}=input as Args
  const outer=op??action
  const key=outer==='music'?'song':outer
  if(typeof key!=='string'||!groups.has(key)||args!==undefined&&(!args||typeof args!=='object'||Array.isArray(args)))return input
  const {op:inner,do:sub,...params}=(args??{}) as Args
  const actions=[inner,sub,op===undefined?undefined:action].filter(x=>x!==undefined)
  if(actions.length!==1||typeof actions[0]!=='string')return input
  if(Object.keys(flat).some(k=>!['q','source','bvid','game','cell','version','offset','id'].includes(k)||Object.hasOwn(params,k)))return input
  return {op:key,app,args:{do:actions[0],...params,...flat}}
}
