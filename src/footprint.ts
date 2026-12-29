import type {DatabaseSync} from 'node:sqlite'
import {z} from 'zod'

export const labels={
  focus:'专注陪伴',game:'游戏陪伴',notes:'记下便签',organize:'整理便签',memory:'编辑记忆',clock:'调整闹钟',browser:'浏览网页',video:'看视频',music:'听歌',
  album:'抓拍了一帧',collect:'收藏图片',qq:'QQ 互动',star:'打开星邮',private:'星邮 · 私聊',group:'星邮 · 群聊',bottle:'星邮 · 漂流瓶',
  moment:'星邮 · 动态',square:'星邮 · 广场',wolf:'星邮 · 狼人杀',meal:'用餐时光',rest:'作息调整',daily:'日常节律'
}
export type Activity=keyof typeof labels
export function ecology(tool:string,raw='',hidden=false):Activity|undefined{
  if(tool!=='starpost_use'&&!/^feast_[a-z0-9_]{1,48}$/.test(tool))return
  let a
  try{if(raw&&raw.length<=8192)a=JSON.parse(raw)}catch{}
  // Only classify routing fields. A message, recipient or arbitrary tool argument must never become an entry.
  let args=a?.args
  try{if(typeof a?.argsJson==='string')args=JSON.parse(a.argsJson)}catch{}
  if(a?.family==='help')return
  const route=[tool,a?.family,a?.op,a?.action,a?.type,a?.channel,a?.scope,a?.mode,args?.op,args?.action,args?.type,args?.channel,args?.scope,args?.kind]
    .filter(x=>typeof x==='string'&&x.length<65).join(' ').toLowerCase()
  if(tool.startsWith('feast_')){
    if(/feast_(?:reaction|together|combo$)|eat|meal|food|cook|drink|breakfast|lunch|dinner|snack|吃|饭|饮/.test(route))return 'meal'
    if(/life_(?:plan|adjust|day|style)|rest|sleep|wake|bed|nap|作息|睡|起床/.test(route))return 'rest'
    return 'daily'
  }
  const recipient=args?.target??args?.to??a?.to
  const target=typeof recipient==='string'?recipient:''
  if(/^(?:private|dm|peer|user|bot|friend)[:/]/i.test(target))return hidden?undefined:'private'
  if(/private|direct|whisper|私聊|(^|[ _.:/-])(dm|pm)($|[ _.:/-])/.test(route))return hidden?undefined:'private'
  if(/wolf|wolves|mafia|狼人/.test(route))return 'wolf'
  if(/bottle|drift|漂流/.test(route))return 'bottle'
  if(/square|plaza|广场/.test(route))return 'square'
  if(/moment|dynamic|timeline|feed|tweet|动态|(^|[ _.:/-])post($|[ _.:/-])/.test(route))return 'moment'
  if(/group|room|群聊/.test(route)||/^(?:group|room)[:/]/i.test(target)||args?.groupId)return 'group'
  if(['message','send','poke','history'].includes(a?.family)&&target)return hidden?undefined:'private'
  return hidden?undefined:'star'
}
export function safeTitle(value:string){
  const s=value.normalize('NFKC').trim()
  if(!s||s.length>120||/\bBV[a-zA-Z0-9]{10}\b|\bExternal Player\b/i.test(s)||/[\p{Cc}\p{Cf}@#\\/:=%?]|www|https?|\.[a-z]|[。．][a-z]|验证码|地址|密钥|私聊|电话|账号|密码|token|password|secret|cookie|登录|(?:\p{N}|[零〇一二三四五六七八九幺]){3}/iu.test(s.replace(/[\s().+_-]/g,''))||/[\p{L}\p{N}][.。．][a-z]{2}|[a-z\d_-]{28}/iu.test(s))return ''
  return [...s].slice(0,32).join('')
}
const summary=/^(?:(?:番茄钟|自由专注) · \d+ (?:分钟|秒)|(?:[\p{L}\p{N} ·]{1,12}) · (?:单机|联机|同屏) · (?:胜|负|平))$/u
const titleOf=(kind:Activity,title:string,hidden:boolean)=>kind==='focus'||kind==='game'?summary.test(title)?title:'':
  hidden||!['video','music','browser'].includes(kind)?'':safeTitle(title)
const day=(offset:number)=>{
 const d=new Date();d.setDate(d.getDate()-offset)
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export class Footprint{
  constructor(private db:DatabaseSync){
    db.exec('CREATE TABLE IF NOT EXISTS footprint(at INTEGER,day TEXT,kind TEXT,title TEXT); CREATE INDEX IF NOT EXISTS by_day ON footprint(day,at)')
    this.prune()
  }
  private prune(){this.db.prepare('DELETE FROM footprint WHERE day<?').run(day(29))}
  add(kind:Activity,title='',hidden=false){
    if(hidden&&(kind==='private'||kind==='qq'||kind==='star'))return false
    const name=titleOf(kind,title,hidden)
    const now=Date.now()
    const last=this.db.prepare('SELECT * FROM footprint ORDER BY rowid DESC LIMIT 1').get()
    if(last&&last.day!==day(0))this.prune()
    if(last?.kind===kind&&last.title===name&&last.day===day(0)&&now-Number(last.at)<3000&&!['album','focus','game'].includes(kind))return false
    this.db.prepare('INSERT INTO footprint VALUES(?,?,?,?)').run(now,day(0),kind,name)
    return true
  }
  list(input:unknown,hidden=false){
    const {offset}=z.strictObject({offset:z.number().int().min(0).max(29).default(0)}).parse(input)
    const date=day(offset)
    const rows=this.db.prepare('SELECT at,kind,title FROM footprint WHERE day=? ORDER BY at DESC,rowid DESC LIMIT 500').all(date)
    const items=rows.flatMap(row=>{
      const kind=row.kind as Activity
      if(!Object.hasOwn(labels,kind)||hidden&&['private','qq','star'].includes(kind))return []
      return [{kind,at:Number(row.at),label:labels[kind],title:titleOf(kind,String(row.title),hidden)}]
    })
    return {date,offset,items}
  }
}
