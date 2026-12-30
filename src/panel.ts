import {liveActivity} from './feedback.ts'
import {z} from 'zod'
import {readImage} from './album.ts'
import {biliHome} from './bookmarks.ts'
import {command} from './player.ts'
import type {Api,execute} from './commands.ts'
import type {Args,PocketSession} from './session.ts'

type Dispatch=(api:Api,args:Args)=>ReturnType<typeof execute>

export async function invokePanel(session:PocketSession,method:string,arg:Args,dispatch:Dispatch):Promise<unknown>{
  const db=session.store
  switch(method){
    case 'companion':return session.companion.panel(arg)
    case 'mood':return session.companion.mood()
    case 'arcade':{
      if(!session.apps.has('arcade'))throw Error('请先安装口袋游乐厅')
      return session.arcade.panel(arg)
    }
    case 'layout':{
      if(!arg.value)return db.shelf.layout()
      const profile=db.shelf.layout(arg.value)
      session.send({type:'layout'})
      return profile
    }
    case 'catalog':{
      if(arg.op==='install'){
        const {id,on}=z.strictObject({op:z.literal('install'),id:z.string(),on:z.boolean()}).parse(arg)
        session.apps.install(id,on)
        if(!on){
          if(id==='arcade')session.arcade.stop()
          if(id==='cinema'||id==='qq')session.cinema.dates.clearInvite()
          if(id==='qq')session.qq.clear()
          if(id==='music')await session.music?.close()
          if(id==='browser'&&session.phone.state().app==='video')session.endVideo()
          if(id==='cinema'){
            session.desktop?.leave()
            session.cinema.end()
          }
        }
      }else if(arg.op==='add')session.apps.add(arg.app)
      else if(arg.op==='launch'){
        const entry=session.apps.web(String(arg.id))
        if(!entry)throw Error('该应用未安装')
        return session.cinema.site(entry.url,entry.id)
      }
      return session.apps.catalog()
    }
    case 'cinema':{
      if(!session.apps.has('cinema'))throw Error('请先安装小电视')
      return session.cinema.panel(arg)
    }
    case 'interests':return session.rhythm!.interests.panel(arg)
    case 'focusGuard':{
      const {enabled}=z.strictObject({enabled:z.boolean()}).parse(arg)
      db.shelf.save('focusGuard',enabled)
      return session.desktop?.configureFocus(enabled)??{enabled,reason:'unknown',quiet:false}
    }
    case 'state':return {focusGuard:session.desktop?.focusGuard??{enabled:db.shelf.read('focusGuard',true),reason:'unknown',quiet:false},
      activity:liveActivity(session),standalone:session.standalone,name:db.name,preset:db.preset??'xingli',apps:session.apps.list(),rev:db.rev,phone:session.phone.state(),undo:db.canUndo,video:session.player.state(),progress:session.progress(),
      desktop:session.desktop?.state(),windowNotice:session.desktop?.notice||undefined,cowatch:session.together.state(),framesRequested:session.frameCount,display:session.lastDisplay,
      qq:session.preview(session.qq.state()),unread:session.inbox.unread,badge:session.badge}
    case 'badge-dismiss':session.clearBadge();return true
    case 'footprint':return db.footprint.list(arg,session.ctx.cfg.hidePrivate)
    case 'theme':{
      const value=db.theme(arg)
      session.desktop?.command(value.mode==='dark'?'night':'day')
      if(Object.keys(arg).length)session.send({type:'theme'})
      return value
    }
    case 'album':return session.album.list(arg)
    case 'photo':return {...await session.album.photo(arg.id),film:session.cinema.photo(String(arg.id))}
    case 'photo-import':{
      const {bytes,format}=readImage(z.strictObject({image:z.string()}).parse(arg).image)
      const item=await session.album.add(bytes,format,false)
      session.record('collect');return item
    }
    case 'photo-prepare':return session.album.prepare(arg.id)
    case 'photo-cancel':session.album.cancel();return true
    case 'photo-delete':return session.album.remove(arg)
    case 'photo-note':{
      if(!session.apps.has('album')||!session.apps.has('notes'))throw Error('请先安装相册和便签')
      const a=z.strictObject({id:z.string(),caption:z.string().trim().max(240),requestId:z.string().uuid()}).parse(arg)
      const photo=await session.album.photo(a.id)
      const saved=db.mutate({op:'save',rev:db.rev,requestId:a.requestId,category:'相册',
        text:(a.caption||photo.source)+'\n'+photo.source+' · '+new Date(photo.at).toLocaleString('zh-CN')},photo.id)
      session.record('notes')
      return saved
    }
    case 'qq-dismiss':session.qq.clear();return true
    case 'qq-phone':return session.inbox.panel(arg)
    case 'rhythm':return session.rhythm!.state(arg.value)
    case 'qq-tray':return session.stickers!.tray(session.preview(session.qq.state())?.sticker)
    case 'bookmarks':{
      const page=session.currentPage
      return {items:[biliHome,...db.bookmarks.list()],current:page?.title,saved:page&&db.bookmarks.find(page.url)}
    }
    case 'stickers':return session.stickers!.list()
    case 'sticker-picture':return session.stickers!.picture(arg,session.preview(session.qq.state())?.sticker)
    case 'sticker-policy':return session.stickers!.policy.state(arg.value)
    case 'sticker-import':{
      if(!session.apps.has('stickers'))throw Error('请安装表情包库')
      return session.stickers!.import(arg)
    }
    case 'sticker-duel':{
      if(!session.apps.has('stickers'))throw Error('请安装表情包库')
      const {file}=z.strictObject({file:z.string()}).parse(arg)
      await session.stickers!.picture({file})
      const reason=session.stickers!.policy.allow(false)
      if(reason)return {reason}
      session.stickers!.policy.reserve(false)
      session.send({type:'duel',file})
      return {ok:true}
    }
    case 'sticker-edit':return session.stickers!.change(arg)
    case 'sticker-prepare':return session.stickers!.prepare(arg)
    case 'sticker-cancel':session.stickers!.cancel();return true
    case 'sticker-delete':return session.stickers!.change(arg,true)
    case 'touch':session.rhythm?.touch();session.phone.touch();return true
    case 'alarms':return session.cinema.dates.clocks()
    case 'window':{
      const action=z.enum(['fold','unfold','scale','rotate','portrait','landscape','theater']).parse(arg.command)
      if(action==='unfold'){
        session.rhythm?.touch()
        if(session.phone.state().phase==='rest')session.present('home')
        session.desktop?.takeOver()
      }else session.desktop?.command(action)
      session.phone.touch();return true
    }
    case 'music':{
      if(!session.apps.has('music'))throw Error('请先安装听歌')
      if(arg.op==='import'){
        return {url:session.cinema.audioImport(z.string().max(255).parse(arg.name),z.int().positive().max(200*1024*1024).parse(arg.size))}
      }
      if(arg.op==='official'){
        const id=z.string().regex(/^ne:[1-9]\d{0,14}$/).parse(arg.bvid)
        if(!session.apps.has('browser'))throw Error('请先安装浏览器和听歌')
        return session.cinema.site('https://music.163.com/song?id='+id.slice(3),'browser')
      }
      if(['play','playlist','resume','next','prev'].includes(String(arg.op))&&session.phone.state().phase==='rest')session.present('music')
      return session.music!.run(arg,session.life!.signal)
    }
    case 'capture':return session.capture(session.life!.signal,true)
    case 'video':if(arg.command==='pause')session.together.cancel();session.player.control(command.parse(arg.command));return {ok:true}
    case 'pin':session.phone.pin(arg.pin===true);return session.phone.state()
    case 'preview-app':{
      const app=z.string().parse(arg.app)
      if(!session.apps.has(app))throw Error('应用未安装')
      session.desktop?.takeOver()
      session.phone.open(app,'浏览手机',!!session.player.state())
      session.display(app,{action:'tab'})
      return session.phone.state()
    }
    case 'app-page':return session.apps.page(String(arg.app),session.life!.signal)
    case 'app-action':return dispatch('app',arg)
    case 'notes':return {rev:db.rev,undo:db.canUndo,items:db.list(String(arg.q??''),arg.archived===true,z.number().int().nonnegative().parse(arg.offset??0),50).map(n=>({...n,photo:db.photo(n.id)}))}
    case 'history':return db.history(z.number().int().positive().parse(arg.id))
    case 'preview':session.pendingPlan=db.rev;return {rev:db.rev,items:db.preview()}
    case 'organize':{
      if(arg.op==='archive'&&(session.pendingPlan!==db.rev||arg.confirm!==true))throw Error('请重新预览并确认')
      if(!['archive','undo','delete'].includes(String(arg.op)))throw Error('未知操作')
      const {confirm,...cmd}=arg
      const change=db.mutate(cmd);session.pendingPlan=undefined;session.record('organize')
      session.phone.open('notes','便签已更新',!!session.player.state());return change
    }
    case 'export':return db.export(arg.format==='md'?'md':'json')
    case 'memory-excerpts':return session.native.excerpts(arg,session.life!.signal)
    case 'memory-prepare':return session.native.prepare(arg)
    case 'memory-cancel':session.native.cancel(String(arg.token));return true
    case 'memory-confirm':{const saved=await session.native.confirm(arg,session.life!.signal);if(saved.ok)session.record('memory');return saved}
    case 'memory':return session.native.memory(arg.path===undefined?undefined:String(arg.path),session.life!.signal)
    case 'picture':return session.reader.picture(String(arg.pageRef))
    case 'read':case 'act':{
      const {blobs,...publicReply}=await dispatch(method,arg)
      if(!publicReply.failed&&method==='act'&&arg.op==='open')session.desktop?.takeOver()
      return publicReply
    }
    default:throw Error('未开放的面板操作')
  }
}
