import type {DatabaseSync} from 'node:sqlite'
import {destination} from './edge.ts'
import {publicAddresses} from './surf/network.ts'
import {z} from 'zod'

export type Page={url:string,title:string}
type Bookmark=Page & {id:number}
const privateText=/口令|验证码|密码|密钥|token|secret|password|passwd|session|cookie|authorization|api[-_]?key|bearer\s|(?:auth|pwd|key|code|sign|sid)=|@|[\p{Cc}\p{Cf}]|[a-z0-9_-]{32,}/iu
const personal=/(?:^|[./])(?:login|signin|sign-in|logout|oauth2?|auth|admin|private|personal|settings|profile|inbox|messages?|accounts?|billing|checkout|orders?|wallet|passport|mail|captcha|verify|reset|pay|security|localhost|intranet|corp|localdomain|home|internal|lan|local|onion)(?:[./]|$)/i
const video=/^BV[0-9A-Za-z]{10}$/
export const videoUrl=(bvid:string,page=1)=>'https://www.bilibili.com/video/'+bvid+(page>1?'?p='+page:'')
export const playerUrl=(bvid:string,page=1)=>'https://player.bilibili.com/player.html?bvid='+bvid+'&p='+page+'&autoplay=1&muted=1&danmaku=0&refer=0'
export function openBookmark(item:Page,desktop:boolean){
  const page=bookmarkPage(item.url,item.title)
  if(!page)throw Error('未找到公开书签')
  const video=page.url.match(/^https:\/\/www\.bilibili\.com\/video\/(BV[\da-zA-Z]{10})(?:\?p=(\d+))?$/)
  if(video)return desktop?{kind:'go',url:playerUrl(video[1],Number(video[2]||1))}:{kind:'info',bvid:video[1]}
  return {kind:desktop?'go':'page',url:page.url}
}
export const biliHome={id:0,url:'https://m.bilibili.com/',title:'B 站'}
const kind=z.literal('bookmark'),id=z.number().int().nonnegative()
export const bookmarkAction=z.discriminatedUnion('do',[
  z.strictObject({kind,do:z.literal('list'),offset:id.default(0)}),
  z.strictObject({kind,do:z.literal('open'),id}),
  z.strictObject({kind,do:z.literal('save'),title:z.string().trim().min(1).max(40).optional()}),
  z.strictObject({kind,do:z.literal('remove'),id:id.optional()})
])

// Never copy the address bar verbatim. Only public navigation fields survive.
export function bookmarkPage(input:string,title:string):Page|undefined{
  try{
    if(!/^https?:\/\//i.test(input)||input.length>2048)return
    const u=new URL(destination(input))
    const path=decodeURIComponent(u.pathname).normalize('NFKC')
    if(personal.test(u.hostname+path)||privateText.test(u.hostname+path)||/[%\\;?=#]/.test(path)||/[=?&%]/.test(u.hash))return
    u.hash=''
    const bili=['www.bilibili.com','bilibili.com','m.bilibili.com','player.bilibili.com'].includes(u.hostname)
    if(bili)u.searchParams.delete('vd_source')
    for(const [key,value] of u.searchParams){
      if(privateText.test(value.normalize('NFKC'))||!/^[\p{L}\p{N} ._-]{1,100}$/u.test(value))return
      if(!/^(?:id|v|t|p|page|q|lang|keyword|search)$/.test(key)&&
         !(bili&&/^(?:bvid|autoplay|muted|danmaku|refer|spm_id_from|from_source)$/.test(key)))return
    }
    const bv=bili&&(u.hostname==='player.bilibili.com'?u.searchParams.get('bvid'):u.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})\/?$/)?.[1])
    const part=u.searchParams.get('p')??'1'
    if(bv&&!/^[1-9]\d{0,3}$|^10000$/.test(part))return
    const url=bv&&video.test(bv)?videoUrl(bv,Number(part)):u.href
    const name=title.trim().normalize('NFKC')
    if(bv&&video.test(bv)){
      const fallback='B 站 · '+bv+(Number(part)>1?' P'+part:'')
      if(!name||name===fallback||name===bv||/^(?:External Player|哔哩哔哩嵌入式外链播放器)/i.test(name))return {url,title:fallback}
    }
    return {url,title:!name||privateText.test(name)||/https?:|[0-9]{7,}|登录|私信|我的账户/i.test(name)?u.hostname.slice(0,40):Array.from(name).slice(0,40).join('')}
  }catch{return}
}

export class Bookmarks{
  constructor(private db:DatabaseSync){
    db.exec('CREATE TABLE IF NOT EXISTS bookmarks(id INTEGER PRIMARY KEY AUTOINCREMENT,url TEXT NOT NULL UNIQUE,title TEXT NOT NULL)')
  }
  list(){return this.db.prepare('SELECT id,url,title FROM bookmarks ORDER BY id DESC').all() as Bookmark[]}
  find(url:string){return this.db.prepare('SELECT id FROM bookmarks WHERE url=?').get(url)?.id as number|undefined}
  async save(page:Page,signal:AbortSignal){
    const item=bookmarkPage(page.url,page.title)
    if(!item)throw Error('只可收藏公开页面和视频')
    const limit=AbortSignal.any([signal,AbortSignal.timeout(3200)])
    await publicAddresses(new URL(item.url),limit)
    limit.throwIfAborted()
    if(!this.find(item.url)&&Number(this.db.prepare('SELECT count(*) n FROM bookmarks').get()?.n)>=100)throw Error('已收藏 100 项，请先移除不需要的书签')
    return Number(this.db.prepare('INSERT INTO bookmarks(url,title) VALUES(?,?) ON CONFLICT(url) DO UPDATE SET title=excluded.title RETURNING id').get(item.url,item.title)!.id)
  }
  remove(id:number){
    if(!this.db.prepare('DELETE FROM bookmarks WHERE id=?').run(id).changes)throw Error('这条书签已移除')
  }
}
