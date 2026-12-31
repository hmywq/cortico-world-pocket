import type {PocketSession} from './session.ts'
import {safeTitle} from './footprint.ts'

export function liveActivity(s:PocketSession){
  if(!s.life)return ''
  const privateMode=s.ctx.cfg.hidePrivate
  const title=(value='')=>privateMode?'':safeTitle(value)
  const {app}=s.phone.state()
  const b=s.arcade?.activity,m=s.games.state()
  if(app==='arcade'){
    if(m)return '🎮 '+m.name+' · '+(m.result?'本局'+m.result:'第 '+m.moves+' 手')
    if(b)return '🎮 '+(b.game==='four'?'四子棋':'五子棋')+(b.result===undefined?' · 第 '+b.moves+' 手':' · 已结束')
    return '🎮 逛游乐厅'
  }
  const video=s.progress()
  if(video&&video.frames){
    const name=title(s.cinema.title||video.title)
    const label=video.ended?'已看完':video.paused?'已暂停':s.cinema.reel?'刷竖屏':({solo:'她在看',together:'一起看',quiet:'安静挂播'})[s.together.state().mode]
    return '📱 '+label+(name?' · '+name:'')
  }
  if(s.companion?.busy&&app!=='music')return s.companion.paused?'📖 专注暂停':'📖 书房专注中'
  const music=s.music?.state()
  if(music?.track&&['playing','loading','paused'].includes(music.status)){
    const name=title(music.track.title)
    return '♫ '+(music.status==='playing'?'正在听':music.status==='paused'?'已暂停':'正在准备')+(name?'《'+name+'》':'音乐')
  }
  if(!privateMode&&s.away?.summary)return s.away.summary
  if(app==='qq')return '查看消息'
  if(app==='footprint')return '翻看足迹'
  if(app==='cinema')return '挑选影片'
  if(app==='browser')return '浏览网页'
  if(app==='music')return '挑选音乐'
  return ''
}
