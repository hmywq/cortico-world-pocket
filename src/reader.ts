import {SongSource} from './song-source.ts'
import {readImage} from './album.ts'
import {Comments} from './danmaku.ts'
import { z } from 'zod'
import { SnapshotCache, estimateTokens, type Material } from './surf/snapshots.ts'
import { PublicClient, ReadError,validatePublicUrl } from './surf/network.ts'
import { SURFING_DEFAULTS } from './surf/config.ts'
import {documentPage,type Visual} from './surf/documents.ts'
import type { BiliClient } from './surf/bili.ts'

export const reading=z.strictObject({
  kind:z.enum(['page','search','bili','info','comments','subtitles']),
  q:z.string().trim().min(1).max(240).optional(),url:z.string().max(8192).optional(),
  bvid:z.string().regex(/^BV[0-9A-Za-z]{10}$/).optional(),cid:z.number().int().positive().optional(),
  mode:z.enum(['auto','text','visual']).optional(),pageRef:z.string().min(1).max(256).optional(),
  linkId:z.string().regex(/^L[1-9]\d*$/).optional(),cursor:z.string().min(1).max(256).optional(),
  sources:z.array(z.enum(['bili','tieba','moegirl','baike','nbnhhsh'])).min(1).max(5).optional(),
  aid:z.number().int().positive().optional(),p:z.number().int().positive().optional(),sort:z.enum(['hot','time']).optional(),
  rpid:z.string().regex(/^[1-9]\d{0,19}$/).optional(),root:z.string().regex(/^[1-9]\d{0,19}$/).optional(),
  page:z.number().int().min(1).max(10000).optional(),offset:z.number().int().min(0).max(2_000_000).optional()
})
const cut=(s:string,n:number)=>Array.from(s).slice(0,n).join('')
type Link={id:string,url:string}
function linked(text:string,links:Link[]){
  const found=new Map<string,Link>(),byId=new Map(links.map(link=>[link.id,link]))
  const body=text.replace(/\[(L\d+)\]/g,(marker,id)=>{
    const link=byId.get(id)
    if(!link)return ''
    found.set(id,link)
    return marker
  })
  return {text:body,links:[...found.values()]}
}
export function receipt(value:Record<string,unknown>,cap=200){
  if(value.projection&&typeof value.projection==='object')return receipt(value.projection as Record<string,unknown>,cap)
  // Keep the reference map and text under the same budget. Page cursors count source UTF-16 units.
  if(Array.isArray(value.links)&&value.links.length&&typeof value.text==='string'){
    const {text,links,...meta}=value
    const offset=Number(meta.offset??0)
    const page=(end:number)=>JSON.stringify({...meta,...linked(text.slice(0,end),links),
      ...(end<text.length?{more:true,next:offset+end}:{})})
    const full=page(text.length)
    if(estimateTokens(full)<=cap)return full
    let lo=0,hi=text.length
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2)
      if(estimateTokens(page(mid))<=cap)lo=mid
      else hi=mid-1
    }
    const end=text.slice(0,lo).replace(/\[(?:L\d*)?$|[\ud800-\udbff]$/,'').length
    if(!end){
      // One exceptionally long URL may exceed the whole allowance. Skip only its marker.
      const skip=text.match(/^\[L\d+\]/)?.[0].length??1
      return JSON.stringify({ok:true,text:'',links:[],more:true,next:offset+skip})
    }
    return page(end)
  }
  const raw=JSON.stringify(value)
  if(estimateTokens(raw)<=cap)return raw
  const {text,items,...meta}=value
  const clipped:Record<string,unknown>={...meta,more:true}
  if(Array.isArray(items)){
    const rows:unknown[]=[]
    for(const row of items){
      const reserve=typeof text==='string'?text.slice(0,240):undefined
      if(estimateTokens(JSON.stringify({...clipped,text:reserve,items:[...rows,row]}))>cap)break
      rows.push(row)
    }
    if(rows.length)clipped.items=rows
  }
  if(typeof text==='string'){
    const chars=Array.from(text)
    let lo=0,hi=Math.min(chars.length,cap*4)
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2)
      if(estimateTokens(JSON.stringify({...clipped,text:chars.slice(0,mid).join('')}))<=cap)lo=mid
      else hi=mid-1
    }
    clipped.text=chars.slice(0,lo).join('')
  }
  const out=JSON.stringify(clipped)
  return estimateTokens(out)<=cap?out:JSON.stringify({ok:value.ok??true,rev:value.rev,more:true})
}

export class Reader {
  private comments?:Comments
  private bili?:BiliClient
  private cache=new SnapshotCache()
  private subtitles?:{id:string,until:number,material:Material}
  private image?:{ref:string,data:NonNullable<Material['image']>}
  readonly songs:SongSource
  constructor(private client=new PublicClient()){this.songs=new SongSource(client)}
  clear(){this.comments=undefined;this.cache.clear();this.image=undefined;this.subtitles=undefined;this.bili=undefined}
  pageUrl(ref:string){
    try{return this.cache.source(ref,SURFING_DEFAULTS).url}
    catch{return ''} // A search snapshot can be read but has no single page to save.
  }
  picture(ref:string){
    if(!this.image||this.image.ref!==ref)throw Error('请重新打开原图')
    const {mime,bytes}=this.image.data
    if(bytes.length>4500000)throw Error('已返回原图，超过手机预览大小')
    return 'data:'+mime+';base64,'+Buffer.from(bytes).toString('base64')
  }
  async resolveCard(input:unknown,signal:AbortSignal){
    const {card,details,query}=z.object({card:z.string().min(2).max(52),details:z.string().min(1).max(260),query:z.string().min(1).max(100)}).parse(input)
    const normal=(s:string)=>s.normalize('NFKC').replace(/\s/g,'')
    const matches=async(q:string)=>{
      const found=await this.read({kind:'bili',q},signal)
      return found.items.filter((v:Record<string,unknown>)=>
        normal(String(v.title))===normal(card)&&v.author&&normal(details).includes(normal(String(v.author))))
    }
    let rows=await matches(query)
    if(!rows.length&&normal(query)!==normal(card))rows=await matches(card)
    if(rows.length!==1)throw Error('未唯一匹配标题和 UP 主，请用 bili 搜索后确认')
    return String((rows[0] as Record<string,unknown>).bvid)
  }
  async availability(bvid:string,signal:AbortSignal){
    if(!/^BV[A-Za-z0-9]{10}$/.test(bvid))return
    const op=this.client.operation({requestTimeoutMs:2800,maxDownloadBytes:700000},signal)
    try{
      const r=await op.get('https://api.bilibili.com/x/web-interface/view?bvid='+bvid,
        {allowHost:h=>h==='api.bilibili.com',headers:{referer:'https://www.bilibili.com/'}})
      if(r.status!==200)return
      const data=JSON.parse(r.body.toString())
      if([-400,-404,62002,62004].includes(data.code))return {unavailable:true,title:''}
      if(data.code===0&&data.data?.bvid===bvid)return {unavailable:false,title:String(data.data.title??'').slice(0,90)}
    }catch{/* A catalogue outage must not stop the official player. */}
    finally{op.close()}
  }
  async musicVideos(q:string,signal:AbortSignal){
    this.bili??=new (await import('./surf/bili.ts')).BiliClient()
    // A cold search can include guest setup, navigation metadata and the two search scopes.
    const op=this.client.operation({requestTimeoutMs:8000,maxDownloadBytes:1400000},signal)
    try{
      const page=await this.bili.search(q,1,op,true)
      return page.units.flatMap(u=>u.kind==='result'?[u.value]:[])
    }finally{op.close()}
  }
  async cover(bvid:string,signal:AbortSignal){
    const url=this.bili?.cover(bvid)
    if(!url)return ''
    const op=this.client.operation({requestTimeoutMs:3000,maxDownloadBytes:320000},signal)
    try{
      const res=await op.get(url+'@240w_240h_1c.webp',{allowHost:h=>/^i[0-9]\.hdslb\.com$/.test(h)})
      if(res.status!==200)return ''
      const data='data:image/webp;base64,'+res.body.toString('base64')
      readImage(data)
      return data
    }finally{op.close()}
  }
  async lyrics(bvid:string,signal:AbortSignal){
    const op=this.client.operation({requestTimeoutMs:4200,maxDownloadBytes:1024*1024},signal)
    try{
      this.bili??=new (await import('./surf/bili.ts')).BiliClient()
      const m=await this.bili.read({bvid,p:1},op,0,{maxSubtitleRetries:0,subtitleRetryDelayMs:0})
      return m.units.flatMap(u=>u.kind==='text'&&u.startSec!=null&&u.endSec!=null?
        [{start:u.startSec,end:u.endSec,line:u.text.replace(/^\[.*?\]\s*/,'').trim().slice(0,90)}]:[])
    }finally{op.close()}
  }
  async danmaku(bvid:string,page:number,seconds:number,signal:AbortSignal){
    this.bili??=new (await import('./surf/bili.ts')).BiliClient()
    return (this.comments??=new Comments(this.client)).nearby(this.bili,bvid,page,seconds,signal)
  }
  async nearby(bvid:string,page:number,seconds:number,signal:AbortSignal){
    const id=bvid+'-'+page
    if(!this.subtitles||this.subtitles.id!==id||this.subtitles.until<Date.now()){
      const op=this.client.operation({requestTimeoutMs:3000,maxDownloadBytes:2*1024*1024},signal)
      try{
        this.bili??=new (await import('./surf/bili.ts')).BiliClient()
        const material=await this.bili.read({bvid,p:page},op,3,{maxSubtitleRetries:1,subtitleRetryDelayMs:450})
        signal.throwIfAborted()
        this.subtitles={id,until:Date.now()+900000,material}
      }finally{op.close()}
    }
    return this.subtitles.material.units.flatMap(u=>u.kind==='text'&&u.startSec!=null&&u.endSec!=null&&u.endSec>=seconds-7&&u.startSec<=seconds+3?[u.text]:[]).join('').trim().slice(0,360)
  }
  async read(input:unknown, signal?:AbortSignal,visual?:Visual){
    const parsed=reading.safeParse(input)
    if(!parsed.success)throw Error('请检查浏览动作、模式和参数')
    const a=parsed.data
    if(a.kind!=='page'&&(a.mode||a.pageRef||a.linkId)||a.kind!=='comments'&&(a.root||a.rpid||a.sort)
      ||a.kind!=='subtitles'&&(a.p||a.cid)||a.kind!=='search'&&a.sources||a.cursor&&(a.page||a.offset!=null||a.mode||a.linkId))
      throw Error('请沿用原目标续读，切换模式或页码时不带 cursor')
    const op=this.client.operation({requestTimeoutMs:a.kind==='bili'?7500:24000,maxDownloadBytes:8*1024*1024},signal)
    const config=SURFING_DEFAULTS
    const store=(m:Material)=>{
      op.signal.throwIfAborted()
      return this.page(this.cache.put(m,config),m.key,a.kind,a.offset)
    }
    const resume=async(key:string,cursor:string,load?:(position:number)=>Promise<Material>)=>{
      const batch=this.cache.nextBatch(cursor,key,config)
      if(!batch)return this.page(cursor,key,a.kind)
      if(!load)throw Error('请使用回执中的编号链接')
      if(!batch.cursor){
        const m=await load(batch.position)
        op.signal.throwIfAborted()
        batch.cursor=this.cache.put(m,config)
        this.cache.rememberNextBatch(cursor,batch.cursor)
      }
      return this.page(batch.cursor,key,a.kind)
    }
    try{
      if(a.kind==='page'){
        if(!!a.pageRef===!!a.url||!a.pageRef&&(a.linkId||a.cursor))throw Error('需要公开 URL，或 pageRef 配合 linkId、cursor 或页码')
        let target=a.url,saved:Uint8Array|undefined
        if(a.pageRef){
          if(a.linkId){
            const link=this.cache.link(a.pageRef,a.linkId,config)
            if(typeof link!=='string')return await resume(link.key,link.cursor,async()=>
              (await import('./surf/sites.ts')).continueTieba(link.more,config.search.maxResults,op))
            const url=validatePublicUrl(link)
            if(url.origin==='https://zh.moegirl.org.cn'&&!url.search&&!url.hash&&a.mode!=='visual'&&!a.page)
              return store(await (await import('./surf/sites.ts')).openMoegirl(url,op))
            target=link
          }else if(a.mode||a.page){
            const source=this.cache.source(a.pageRef,config)
            target=source.url;saved=source.pdf
          }else{
            const {cursor,key}=this.cache.pageCursor(a.pageRef,a.cursor,config)
            return this.page(cursor,key,a.kind,a.offset)
          }
        }
        return store(await documentPage(target!,a,op,visual,saved))
      }
      const {BiliClient,biliKey,biliCommentsKey}=await import('./surf/bili.ts')
      const bili=this.bili??=new BiliClient()
      if(a.kind==='search'||a.kind==='bili'){
        const q=a.q
        if(!q)throw Error('请输入搜索词')
        if(a.kind==='bili'){
          const fetch=(page:number)=>bili.search(q,page,op)
          return a.cursor?await resume('search:'+q,a.cursor,fetch):store(await fetch(a.page??1))
        }
        if(a.cursor)return await resume('site-search:'+q,a.cursor)
        const m=await (await import('./surf/sites.ts')).searchSites(q,a.sources,config.search,bili,op)
        if(!m.title)throw Error(m.units.flatMap(u=>u.kind==='text'?[u.text]:[]).join('').trim()||'站点未返回可读结果')
        return store(m)
      }
      const video={bvid:a.bvid,aid:a.aid,cid:a.cid,url:a.url,p:a.p}
      if(a.kind==='comments'){
        if(a.root&&a.rpid||a.sort&&(a.root||a.rpid))throw Error('楼中楼只需要 rpid，不带 sort')
        const opts={...video,sort:a.sort,root:a.rpid??a.root}
        const fetch=(position:number)=>bili.readComments(opts,position,op)
        return a.cursor?await resume(biliCommentsKey(opts),a.cursor,fetch):store(await fetch(opts.root?1:0))
      }
      if(a.cursor)return await resume((a.kind==='info'?'info:':'')+biliKey(video),a.cursor)
      return store(a.kind==='info'?await bili.readInfo(video,op):await bili.read(video,op,30))
    }catch(e){
      if(e instanceof ReadError&&e.kind==='address_denied')throw new ReadError('address_denied','仅允许可核实的公网地址，已拦截本地或代理虚拟地址')
      throw e
    }finally{op.close()}
  }
  private page(cursor:string,key:string,kind:string,offset=0){
    const {material:m,ref,row,offset:position,after,batch}=this.cache.view(cursor,key,SURFING_DEFAULTS)
    if(row<0)throw Error('请沿用原查询续读')
    const body=m.units.flatMap(u=>u.kind==='text'?[u.text]:[]).join('').replace(/[\u0000-\u0008\u000b-\u001f]/g,' ')
    const rows=m.units.flatMap(u=>u.kind==='text'||m.kind==='bili'?[]:[{...u.value,title:cut(String(u.value.title),70)}])
    const links=Object.entries(m.links??{}).map(([id,url])=>({id,url}))
    const at=position+offset,start=rows.length&&!body.length?row+offset:row
    const {author,bvid,page,pages,cid,isAi,language,sort,part}=m.scope
    const linkedPage=m.kind==='page'||m.kind==='site-search'
    const image=at===0&&row===0?m.image:undefined
    if(image)this.image={ref,data:image}
    const meta={kind,title:cut(m.title,96),pageRef:linkedPage?ref:undefined,author,bvid,page,pages,cid,isAi,language,sort,part,
      nextPage:m.kind==='search'?m.nextBatch:undefined,format:m.scope.kind,image:image?.mime,bytes:image?.bytes.length,
      truncated:m.sourceTruncated||undefined}
    // Keep URLs out of the context. L numbers resolve only within this immutable snapshot.
    const pack=(take:number,end:number)=>{
      const text=body.slice(at,end).replace(/\[(?:L\d*)?$|[\ud800-\udbff]$/,'')
      const next=at+text.length,local=take<rows.length||next<body.length
      const more=local?after(take,next):m.nextBatch!=null&&m.kind!=='site-search'&&!m.sourceTruncated?batch:undefined
      return {ok:true,...meta,text:text||undefined,items:take>start||m.kind==='search'&&!rows.length?rows.slice(start,take):undefined,cursor:more}
    }
    const fits=(take:number,end:number)=>estimateTokens(JSON.stringify(pack(take,end)))<=800
    let take=start,lo=at,hi=Math.min(body.length,at+2750)
    while(take<rows.length&&fits(take+1,Math.min(hi,at+120)))take++
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2)
      if(fits(take,mid))lo=mid
      else hi=mid-1
    }
    const projection=pack(take,lo)
    if(!fits(take,lo)||!projection.text&&take===start&&(start<rows.length||at<body.length))throw Error('单条材料过大，无法继续阅读')
    const partText=body.slice(at,at+24000).replace(/\[(?:L\d*)?$|[\ud800-\udbff]$/,'')
    // The panel and the shorter model projection stop at different positions in this snapshot.
    const next=at+partText.length<body.length?at+partText.length:undefined
    return {...meta,...linked(partText,links),items:rows.slice(start),offset:at,
      next,nextCursor:next==null?undefined:after(row,next),
      more:!linkedPage&&m.nextBatch!=null?batch:undefined,projection,attachment:image}
  }
}
