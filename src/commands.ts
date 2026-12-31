import type {BlobInput} from 'cortico/core/types.ts'
import {z} from 'zod'
import {wall} from './album.ts'
import {edgeOps,edgeAction,edgeView,decodeShot} from './edge.ts'
import {play} from './player.ts'
import {screenOps,screenAction} from './screen-actions.ts'
import {lifeAction} from './life-actions.ts'
import {biliHome,bookmarkAction,bookmarkPage,openBookmark,playerUrl,videoUrl} from './bookmarks.ts'
import {receipt} from './reader.ts'
import {estimateTokens} from './surf/snapshots.ts'
import {appPage,backgroundQuiet,explainEmpty,menuCap} from './menu.ts'
import {correction,selection} from './guide.ts'
import type {Args,Payload,PocketSession} from './session.ts'

export type Api='act'|'read'|'app'
const simple=z.strictObject({kind:z.enum(['state','notes','alarms']),id:z.number().int().positive().optional(),
  q:z.string().max(120).optional(),archived:z.boolean().optional(),offset:z.number().int().nonnegative().optional()})
const uiOnly=z.union([z.strictObject({op:z.literal('close')}),z.strictObject({op:z.literal('open'),app:z.string().optional()})])

async function screen(session:PocketSession,signal:AbortSignal):Promise<Payload>{
  const {phase,app}=session.phone.state()
  if(phase==='rest'||phase==='putting')return {ok:true,phase:'rest'}
  if(app==='home')return {ok:true,app}
  const id=app==='video'?'browser':app
  const builtin=session.apps.builtin(id)
  if(session.apps.web(id))return {ok:true,app:id,mode:'手机内网页',actions:{launch:'在隔离视口打开已安装网页'}}
  if(!builtin)return {ok:true,app:id,...await session.apps.page(id,signal)}
  if(id==='qq')return {ok:true,app:id,actions:builtin.actions,unread:session.inbox.privacy?0:session.inbox.unread,
    hint:'手机未读只计数。用 QQ 原生 qq_inbox 查收、qq_send 回复，无需重复发送。'}
  if(id==='memory')return {ok:true,app:id,actions:builtin.actions,mode:'主人面板查改，桌宠沿用原生记忆工具'}
  if(id==='music'&&session.music){
    const {status,seconds,source,muted}=session.music.state()
    return {ok:true,app:id,actions:builtin.actions,status,seconds,source,muted}
  }
  const video=id==='browser'?session.progress():null
  if(video)return {ok:true,app:id,video:session.ctx.cfg.hidePrivate?{title:'视频'}:{...video,title:video.title.slice(0,30)},cowatch:session.together.state().mode,
    actions:{...session.apps.has('album')?{capture:'保存到相册'}:{},watch:'当前帧',cowatch:'on=false',bookmark:'do:save/remove/list',...(session.mobile?{wide:'on',snapshot:'编号',tap:'id',leave:'退出网页'}:{close:'关闭播放'})}}
  return {ok:true,app:id,actions:builtin.actions,...(id==='notes'?{rev:session.store.rev}:{}),
    ...(id==='about'?{name:session.store.name}:{})}
}

export async function execute(session:PocketSession,api:Api,args:Args,parent?:AbortSignal){
  let cap=menuCap
  let blobs:BlobInput[]|undefined
  let projected:Payload|undefined
  let result:Payload
  let failed=false
  const life=session.life
  try{
    if(!life)throw Error('手机未启动')
    const db=session.store
    const signal=parent?AbortSignal.any([life.signal,parent]):life.signal
    signal.throwIfAborted()
    const book=api==='read'&&args.kind==='bookmark'?bookmarkAction.safeParse(args):undefined
    if(book&&!book.success)throw Error('请使用 save、remove、list 或 open 和对应参数')
    if(book?.data?.do==='open'){
      const id=book.data.id
      const item=id===0?biliHome:db.bookmarks.list().find(b=>b.id===id)
      if(!item)throw Error('未找到公开书签')
      args=openBookmark(item,!!session.desktop)
    }
    if(api==='app'){
      const app=String(args.app)
      const page=await session.apps.page(app,signal,String(args.op),args.args)
      session.present(app,String(args.op))
      result={ok:true,app,...page}
    }else if(api==='act'){
      if(args.op==='rename'){
        if(Object.keys(args).length!==2)throw Error('只需要名称')
        const name=db.rename(args.name)
        session.send({type:'name',name})
        session.present('about','rename')
        result={ok:true,name}
      }else if(args.op==='play'){
        const p=play.safeParse(args)
        if(!p.success)throw Error('请提供 BV 号和有效分 P')
        session.reading?.abort()
        const metadata=session.desktop?await session.reader.availability(p.data.bvid,signal):undefined
        signal.throwIfAborted()
        if(metadata?.unavailable)throw Error('视频已失效，请换一个 BV 号或刷精选')
        session.together.set(false);session.title=metadata?.title??''
        session.phone.open('video','准备播放 · P'+p.data.page,true)
        session.display('browser',{action:'play',bvid:p.data.bvid,part:p.data.page})
        try{await session.player.open(p.data.bvid,p.data.page)}
        catch(error){
          if(!signal.aborted&&session.phone.state().app==='video')session.phone.open('browser','播放未启动')
          throw error
        }
        const current=session.player.state()
        if(current&&!session.title)void session.reader.read({kind:'info',bvid:p.data.bvid},AbortSignal.any([life.signal,AbortSignal.timeout(4800)])).then(info=>{
          if(session.player.state()===current){
            session.title=info.title
            if(session.phone.state().app==='video')session.display('browser',{action:'play',bvid:current.bvid,part:current.page,label:session.title})
          }
        }).catch(()=>{})
        if(signal.aborted){await session.player.close();signal.throwIfAborted()}
        session.beginWatching()
        session.phone.open('video','B 站 · P'+p.data.page,true)
        session.send({type:'video',open:true})
        const quiet=backgroundQuiet(session)
        result={ok:true,window:quiet?'background':'opened',...(quiet?{summary:'后台静音'}:{}),bvid:p.data.bvid,page:p.data.page}
      }else if(args.op==='save'){
        const before=db.rev
        const saved=db.mutate(args)
        if(saved.rev>before)session.record('notes')
        result={ok:true,...saved}
        session.phone.open('notes','已保存便签',!!session.player.state())
      }else{
        const parsed=uiOnly.safeParse(args)
        if(!parsed.success)throw Error('只允许打开、播放、收起或保存')
        if(parsed.data.op==='open'){
          const app=parsed.data.app??'home'
          if(!session.apps.has(app))throw Error('应用未安装')
          if(app==='qq'&&session.apps.builtin('qq'))session.inbox.focusUnread()
          session.phone.open(app,'打开手机',!!session.player.state())
          session.display(app,{action:'open'})
          result=appPage(session,0,await screen(session,signal))
        }else{
          session.clearBadge();session.qq.clear();session.reading?.abort();session.watchJob?.abort();session.phone.close()
          await Promise.all([session.player.close(),session.desktop?.close()])
          result=await screen(session,signal)
        }
      }
    }else if(book?.data&&book.data.do!=='open'){
      const a=book.data,books=db.bookmarks
      if(a.do==='list'){
        const all=[biliHome,...books.list()]
        const items=all.slice(a.offset,a.offset+6).map(({id,title})=>({id,title:Array.from(title).slice(0,18).join('')}))
        const next=a.offset+items.length
        result={ok:true,items,...(next<all.length?{next}:{})}
      }else{
        const page=session.currentPage
        if(a.do==='save'){
          if(!page)throw Error('请先打开公开页面或视频')
          result={ok:true,id:await books.save({...page,title:a.title??page.title},signal)}
        }else{
          const id=a.id??(page&&books.find(page.url))
          if(!id)throw Error('请指定收藏编号或打开已收藏的页面')
          books.remove(id);result={ok:true,removed:id}
        }
        session.bookmarksChanged()
      }
    }else if(args.kind==='apps'){
      const a=z.strictObject({kind:z.literal('apps'),offset:z.int().nonnegative().default(0)}).parse(args)
      result=appPage(session,a.offset)
    }else if(screenOps.has(String(args.kind))){
      cap=420;result=await screenAction(session,args,signal)
    }else if(['arcade','study','footprint'].includes(String(args.kind))){
      cap=440
      result=await lifeAction(session,args)
    }else if(args.kind==='cinema'){
      if(!session.apps.has('cinema'))throw Error('应用未安装')
      result=await session.cinema.action(args,signal)
      if(['search','list'].includes(String(args.do))&&Array.isArray(result.items))
        Object.assign(result,selection('cinema',result.items))
      cap=650
    }else if(args.kind==='set_wallpaper'){
      const a=z.strictObject({kind:z.literal('set_wallpaper'),wall}).parse(args)
      db.theme({wall:a.wall})
      session.send({type:'theme'})
      result={ok:true,wall:a.wall}
    }else if(args.kind==='pick'){
      const hint=session.stickers!.policy.allow(true)
      const {items,files}=hint?{items:[],files:[]}:await session.stickers!.pick(args)
      signal.throwIfAborted()
      if(!hint){
        session.phone.open('stickers','正在挑表情包',!!session.player.state())
        session.display('stickers',{action:'pick',files})
      }
      result={ok:true,items,hint:hint||undefined}
    }else if(args.kind==='cowatch'){
      const data=z.strictObject({kind:z.literal('cowatch'),on:z.boolean()}).parse(args)
      session.mode(data.on)
      result={ok:true,...session.together.state()}
    }else if(edgeOps.has(String(args.kind))){
      const action=edgeAction(args)
      if(!session.desktop)throw Error('需要 Windows 独立手机。可用 page、bili、search 阅读')
      if(['drag','hidden','sleep'].includes(session.phone.state().mode))throw Error('请在桌宠停稳后打开')
      if(action.kind==='leave'){
        session.browsing?.abort();session.desktop.leave()
        session.endVideo()
        result={ok:true}
      }else{
        if(session.player.state()&&action.kind==='go')await session.player.close()
        session.reading?.abort()
        session.article=undefined
        if(!session.player.state())session.phone.open('browser','手机浏览')
        session.display('browser',{action:'web'})
        session.browsing?.abort()
        const operation=session.browsing=new AbortController()
        const browsing=AbortSignal.any([signal,operation.signal])
        let response=await session.desktop.edge(action,browsing)
        if(action.kind==='tap'&&response.card){
          const id=await session.reader.resolveCard(response,browsing)
          if(!session.desktop||session.phone.state().app!=='browser'||session.phone.state().phase==='putting')throw Error('已离开浏览器')
          response=await session.desktop.edge({kind:'go',url:playerUrl(id)},browsing)
        }
        const reply=edgeView.parse(response)
        const elements=reply.elements
        if(reply.notice&&action.kind==='go'&&new URL(action.url).hostname==='www.douyin.com'&&reply.notice.startsWith('抖音 · 零脚本'))
          result={ok:true,mode:'仅供主人浏览',notice:reply.notice}
        else if(reply.notice){failed=true;result={ok:false,error:reply.notice}}
        else result={ok:true,...reply}
        cap=600
        if(elements)while(elements.length&&estimateTokens(JSON.stringify(result))>cap)elements.pop()
      }
    }else if(args.kind==='song'){
      if(!session.apps.builtin('music'))throw Error('请先安装听歌')
      const {kind,do:op,...params}=args
      if(typeof op!=='string'||Object.hasOwn(params,'op')||op==='refresh')throw Error('请按听歌提示操作')
      if(['sleep','hidden','drag'].includes(session.phone.state().mode)&&!['stop','pause'].includes(op))throw Error('请在桌宠停稳后打开')
      session.present('music')
      const data=await session.music!.run({op,...params},signal)
      session.send({type:'songs',search:op==='search',searchSource:data.searchSource,list:params.list??params.name})
      const selected=data.playlists.find(x=>x.name===params.list)
      const rows=op==='search'?data.results:params.from==='local'?data.local:selected?.items??data.favorites
      cap=500
      const items=rows.filter(t=>!session.ctx.cfg.hidePrivate||!t.bvid.startsWith('local:')).map(({title,bvid,author,duration,restricted})=>
        ({bvid,title:title.slice(0,28),author:author.slice(0,24),duration,...restricted?{restricted:true}:{}}))
      result={ok:true,status:data.status,seconds:data.seconds,muted:data.muted,mode:data.mode,source:data.source,hint:data.hint,
        ...(['search','list','playlist'].includes(op)?{items,...selection('song',items)}:{example:{op:'state'}}),
        ...(op==='search'?{searchSource:data.searchSource}:{lists:data.playlists.map(l=>l.name)})}
    }else if(args.kind==='capture'){
      if(Object.keys(args).length!==1)throw Error('抓拍只接受当前视频')
      result=await session.capture(signal)
    }else if(args.kind==='watch'){
      if(Object.keys(args).length!==1)throw Error('watch 仅查看手机内当前视频')
      cap=800
      result=await session.watch(signal)
    }else if(['state','notes','alarms'].includes(String(args.kind))){
      const parsed=simple.safeParse(args)
      if(!parsed.success)throw Error('不支持的读取参数')
      const a=parsed.data
      if(a.kind==='state')result=appPage(session,0,await screen(session,signal))
      else if(a.kind==='notes'){
        session.phone.open('notes','翻阅便签',!!session.player.state())
        if(a.id){
          const n=db.get(a.id)
          result={ok:true,rev:db.rev,id:n.id,text:n.text.slice(a.offset??0)}
        }else result={ok:true,rev:db.rev,items:db.list(a.q,a.archived,a.offset,5).map(n=>({id:n.id,text:n.text.slice(0,35),pinned:n.pinned}))}
      }else{
        session.phone.open('clock','同步原生闹钟',!!session.player.state())
        session.display('clock',{action:'alarm_list'})
        const {items,timezone,nativeUnavailable}=await session.cinema.dates.clocks()
        if(nativeUnavailable&&!items.length)throw Error('暂时读不到原生闹钟，请用 alarm_list 核实，勿重复设置')
        result={ok:true,timezone,items:items.slice(a.offset??0).map(a=>({...a,note:a.note.slice(0,30)}))}
        if(nativeUnavailable)result.hint='仅显示本机约片，原生闹钟请用 alarm_list 核实'
      }
    }else {
      if(['drag','hidden','sleep'].includes(session.phone.state().mode))throw Error('请在桌宠停稳后阅读')
      session.reading?.abort()
      session.browsing?.abort();session.desktop?.leave()
      session.article=undefined
      const request=session.reading=new AbortController()
      const combined=AbortSignal.any([signal,request.signal])
      session.phone.open('browser','正在查阅',true)
      const params={kind:args.kind,q:args.q,bvid:args.bvid,url:args.url,mode:args.mode}
      session.display('browser',{action:'loading',params})
      try{
        const {projection,attachment,...page}=await session.reader.read(args,combined,session.desktop?async(url,page,signal)=>{
          const data=await session.desktop!.edge({kind:'visual',url,page},signal)
          return {bytes:decodeShot(data,1150000).jpeg,pages:z.number().int().positive().parse(data.pages),title:String(data.title??'')}
        }:undefined)
        if(page.kind==='page')session.record('browser',page.title)
        projected=projection
        if(attachment)blobs=[attachment]
        combined.throwIfAborted()
        if(typeof page.bvid==='string')session.article=bookmarkPage(videoUrl(page.bvid,Number(page.page)||1),page.title)
        else if(page.kind==='page'&&page.pageRef)session.article=bookmarkPage(session.reader.pageUrl(page.pageRef),page.title)
        cap=800
        result={ok:true,...page}
      }finally{
        if(session.reading===request){
          session.reading=undefined
          if(session.phone.state().app==='browser'){
            if(combined.aborted)session.phone.close()
            else session.phone.open('browser','查看结果',!!session.player.state())
          }
        }
      }
    }
  }catch(error){
    failed=true
    if(args.op==='play'&&!session.player.state()&&session.phone.state().app==='video')session.phone.open('browser','未能启动播放')
    const message=api==='app'?'应用暂未完成操作，请核对动作和参数':error instanceof z.ZodError?'参数不匹配，请照 example 调用':error instanceof Error?error.message:'操作未完成'
    result={ok:false,error:(/ENOENT|EACCES|fetch failed|ECONNREFUSED|SQLITE|[A-Z]:\\/i.test(message)?'资料暂不可用，请核对连接和权限':message).slice(0,120)}
  }
  if(failed&&life&&result.error!=='录屏保护已开启')Object.assign(result,correction(session,args.kind??args.op,args.app))
  // UI owns the full result. The model gets a bounded and separately projected view.
  const view=projected??result
  // An empty row projection can omit items entirely. Text, images and cursors still count as content.
  const emptyRead=projected&&!view.text&&!view.image&&!view.cursor&&Array.isArray(result.items)&&!result.items.length
  const text=receipt(failed?result:explainEmpty(emptyRead?{...view,items:[]}:view,args,cap),cap)
  const reply={text,failed,bytes:Buffer.byteLength(text),tokens:estimateTokens(text)}
  if(life===session.life && life){
    session.send({type:'receipt',...reply})
    if(!failed&&projected)session.display('browser',{action:'result',page:result,params:args})
    if(!failed&&args.kind==='watch')session.display('browser',{action:'seen',label:result.description})
    if(failed&&args.kind!=='bookmark'&&session.phone.state().app==='browser'&&!session.reading)session.display('browser',{action:'error',label:result.error})
    if(!failed&&(args.op==='save'||args.kind==='notes'))session.display('notes',{id:result.id,query:args.q,action:args.op??args.kind})
  }
  return {...reply,data:result,blobs:failed?undefined:blobs}
}
