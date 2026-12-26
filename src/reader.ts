import { z } from 'zod'
import { estimateTokens, type Material } from './surf/snapshots.ts'
import { PublicClient, ReadError, validatePublicUrl } from './surf/network.ts'
import { SURFING_DEFAULTS } from './surf/config.ts'
import type { BiliClient } from './surf/bili.ts'

export const reading=z.strictObject({
  kind:z.enum(['page','search','bili','info','comments','subtitles']),
  q:z.string().trim().min(1).max(180).optional(),url:z.string().max(2048).optional(),
  bvid:z.string().regex(/^BV[0-9A-Za-z]{10}$/).optional(),cid:z.number().int().positive().optional(),
  page:z.number().int().min(1).max(100).optional(),offset:z.number().int().min(0).max(2_000_000).optional()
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
    let end=text.slice(0,lo).replace(/\[(?:L\d*)?$|[\ud800-\udbff]$/,'').length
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
  private bili?:BiliClient
  constructor(private client=new PublicClient()){}
  async nearby(bvid:string,page:number,seconds:number,signal:AbortSignal){
    const op=this.client.operation({requestTimeoutMs:3000,maxDownloadBytes:2*1024*1024},signal)
    try{
      this.bili??=new (await import('./surf/bili.ts')).BiliClient()
      const m=await this.bili.read({url:'https://www.bilibili.com/video/'+bvid+'/?p='+page},op,3,{maxSubtitleRetries:0,subtitleRetryDelayMs:0})
      return m.units.flatMap(u=>u.kind==='text'&&u.startSec!=null&&u.endSec!=null&&u.endSec>=seconds-7&&u.startSec<=seconds+3?[u.text]:[]).join('').trim().slice(0,360)
    }finally{op.close()}
  }
  async read(input:unknown, signal?:AbortSignal){
    const parsed=reading.safeParse(input)
    if(!parsed.success)throw Error('仅支持纯文字请求，请检查来源和参数')
    const a=parsed.data
    if(a.kind==='page'&&!a.url)throw Error('请输入公开网页地址')
    if(['info','comments','subtitles'].includes(a.kind)&&!a.bvid&&!a.url)throw Error('请填写视频 BV 号或链接')
    const op=this.client.operation({requestTimeoutMs:12000,maxDownloadBytes:2*1024*1024},signal)
    try{
      let m:Material
      if(a.kind==='page'){
        const url=validatePublicUrl(a.url??'')
        const p=await op.get(url.href)
        if(p.status!==200)throw Error('网页未允许读取，状态 '+p.status)
        const mime=p.headers['content-type']??''
        if(!/^(text\/(html|plain|markdown)|application\/xhtml\+xml)(;|$)/i.test(mime))throw Error('纯文字模式不读取图片、视频或二进制文件')
        const decoded=new TextDecoder(mime.match(/charset=([\w-]+)/i)?.[1]??'utf-8').decode(p.body)
        if(/^text\/(plain|markdown)/i.test(mime))m={kind:'page',key:p.url,title:url.host,source:p.url,scope:{},units:[{kind:'text',text:decoded}]}
        else m=(await import('./surf/page.ts')).extractHtml(decoded,p.url+(url.hash||''))
      }else{
        this.bili??=new (await import('./surf/bili.ts')).BiliClient()
        const video={bvid:a.bvid,cid:a.cid,url:a.url}
        if(a.kind==='search'||a.kind==='bili'){
          if(!a.q)throw Error('请输入搜索词')
          m=a.kind==='bili'?await this.bili.search(a.q,a.page??1,op)
            :await (await import('./surf/sites.ts')).searchSites(a.q,['baike','moegirl','tieba'],SURFING_DEFAULTS.search,this.bili,op)
          if(a.kind==='search'&&!m.title)throw Error('站点未返回可读结果')
        }else if(a.kind==='info')m=await this.bili.readInfo(video,op)
        else if(a.kind==='comments')m=await this.bili.readComments(video,0,op)
        else m=await this.bili.read(video,op,30)
      }
      const offset=a.offset??0
      const chunks=m.units.flatMap(u=>u.kind==='text'?[u.text]:[])
      const body=chunks.join('').replace(/[\u0000-\u0008\u000b-\u001f]/g,' ')
      const items=m.units.flatMap(u=>u.kind==='text'||a.kind==='subtitles'?[]:[{...u.value,title:cut(String(u.value.title),70)}])
      const links=Object.entries(m.links??{}).map(([id,url])=>({id,url}))
      const chunk=body.slice(offset,offset+24000)
      const part=body.length>offset+chunk.length?chunk.replace(/\[(?:L\d*)?$|[\ud800-\udbff]$/,''):chunk
      const shown=links.length?linked(part,links):{text:part,links:[]}
      return {kind:a.kind,title:cut(m.title,96),...shown,offset,
        next:body.length>offset+part.length?offset+part.length:undefined,items,author:m.scope.author,bvid:m.scope.bvid,nextPage:m.nextBatch}
    } catch(e) {
      if(e instanceof ReadError && e.kind==='address_denied')throw new ReadError('address_denied','仅允许可核实的公网地址，已拦截本地或代理虚拟地址')
      throw e
    } finally {op.close()}
  }
}
