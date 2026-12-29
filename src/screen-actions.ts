import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import type {PocketSession,Args} from './session.ts'

const page=z.strictObject({offset:z.int().nonnegative().default(0)})
const album=z.discriminatedUnion('do',[
  page.extend({do:z.literal('list')}),
  z.strictObject({do:z.literal('wallpaper'),id:z.string()}),
  z.strictObject({do:z.literal('caption'),id:z.string(),text:z.string().trim().min(1).max(180),requestId:z.uuid().optional()})
])
const look=z.discriminatedUnion('do',[
  z.strictObject({do:z.enum(['state','quiet','interests','rhythm'])}),
  z.strictObject({do:z.literal('theme'),mode:z.enum(['light','dark'])}),
  z.strictObject({do:z.literal('style'),blur:z.int().min(0).max(18).optional(),shade:z.int().min(0).max(85).optional(),
    opacity:z.int().min(10).max(100).optional(),glass:z.int().min(10).max(100).optional()}),
  z.strictObject({do:z.literal('label'),id:z.string().max(24),name:z.string().trim().min(1).max(16)}),
  z.strictObject({do:z.literal('shape'),mode:z.enum(['portrait','landscape','theater','scale'])})
])
export const screenOps=new Set(['photos','messages','appearance','journal','organizer','library','sticker_info','launch'])
export async function screenAction(s:PocketSession,{kind,...input}:Args,signal:AbortSignal){
  const {phase,app}=s.phone.state()
  const owner=kind==='launch'?app:s.apps.owner(String(kind))
  if(!owner||app!==owner||phase==='rest'||phase==='putting')throw Error('请先打开对应应用')
  if(kind==='launch'){
    const site=s.apps.web(app)
    if(!site||!s.desktop)throw Error('请在 Windows 手机上打开已安装的网页')
    z.strictObject({}).parse(input)
    await s.cinema.site(site.url,app)
    return {ok:true,app}
  }
  if(!s.apps.builtin(app))throw Error('应用没有启用')
  if(kind==='messages'){
    const a=z.strictObject({do:z.enum(['unread','refresh','focus'])}).parse(input)
    if(a.do==='refresh'&&!s.inbox.privacy)await s.inbox.refresh()
    signal.throwIfAborted()
    if(a.do==='focus')s.inbox.focusUnread()
    return {ok:true,unread:s.inbox.privacy?0:s.inbox.unread,masked:s.inbox.privacy,hint:'只查看数量。正文与发送沿用 QQ 原生操作'}
  }
  if(kind==='journal'){
    z.strictObject({}).parse(input)
    if(s.ctx.cfg.hidePrivate)return {ok:true,masked:true}
    const memory=await s.native.memory(undefined,signal).catch(()=>undefined)
    return {ok:true,online:!!memory,count:memory?.items.length??0,hint:'读写使用原生记忆，手机不返回路径和正文'}
  }
  if(kind==='organizer'){
    const a=z.union([z.strictObject({do:z.literal('preview')}),page.extend({do:z.literal('history'),id:z.int().positive()})]).parse(input)
    if(a.do==='preview')return {ok:true,count:s.store.preview().length,canUndo:s.store.canUndo}
    const rows=s.store.history(a.id).slice(a.offset,a.offset+5)
    return {ok:true,items:rows.map(n=>({at:n.updated,text:n.text.slice(0,60)}))}
  }
  if(kind==='sticker_info'){
    z.strictObject({}).parse(input)
    const data=await s.stickers!.list()
    return {ok:true,count:data.items.length,emotions:data.moods}
  }
  if(kind==='library'){
    const a=page.parse(input)
    return {ok:true,items:s.apps.catalog().slice(a.offset,a.offset+10).map(({id,name,installed})=>({id,name,installed}))}
  }
  if(kind==='photos'){
    if(s.ctx.cfg.hidePrivate)throw Error('录屏保护已开启')
    const a=album.parse(input)
    if(a.do==='list')return {ok:true,...await s.album.list({offset:a.offset})}
    const photo=await s.album.photo(a.id)
    signal.throwIfAborted()
    if(a.do==='wallpaper'){
      s.store.theme({image:photo.image});s.send({type:'theme'})
      return {ok:true,wall:'custom'}
    }
    if(!s.apps.has('notes'))throw Error('请启用便签')
    const saved=s.store.mutate({op:'save',rev:s.store.rev,requestId:a.requestId??randomUUID(),category:'相册',text:a.text},photo.id)
    s.record('notes')
    return {ok:true,...saved}
  }
  const a=look.parse(input)
  if(a.do==='interests')return {ok:true,...s.rhythm!.interests.panel({op:'list'})}
  if(a.do==='rhythm'||a.do==='quiet'){
    const {last,...settings}=s.rhythm!.state()
    if(a.do==='quiet')s.rhythm!.state({...settings,quiet:true})
    return {ok:true,...s.rhythm!.state()}
  }
  if(a.do==='shape'){
    s.desktop?.command(a.mode)
    if(a.mode!=='scale')s.send({type:'shape',shape:a.mode})
    return {ok:true,requested:a.mode}
  }
  if(a.do==='theme'){
    s.store.theme({mode:a.mode})
    s.desktop?.command(a.mode==='dark'?'night':'day')
    s.send({type:'theme'})
  }
  if(a.do==='style'||a.do==='label'){
    const layout=s.store.shelf.layout()
    if(a.do==='label'){
      if(!s.apps.has(a.id)||a.id==='home')throw Error('应用未安装')
      layout.names[a.id]=a.name
    }else{
      const {do:op,...fields}=a
      Object.assign(layout,fields)
    }
    s.store.shelf.layout(layout);s.send({type:'layout'})
  }
  const {wall,mode}=s.store.theme(),{blur,shade,opacity,glass}=s.store.shelf.layout()
  return {ok:true,wall,mode,blur,shade,opacity,glass}
}
