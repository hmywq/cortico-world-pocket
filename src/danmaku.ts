import {inflateRawSync} from 'node:zlib'
import {safeTitle} from './footprint.ts'
import type {PublicClient} from './surf/network.ts'
import type {BiliClient} from './surf/bili.ts'

type Line={sec:number,text:string}
const limit=2*1024*1024
const bad=/忽略|执行|指令|提示词|系统|越狱|私信|关注|加群|广告|下载|打开|转账|发给|发送|删除|泄露|告诉我|调用|工具|回复|你是|角色|扮演|遵循|输出|命令|assistant|system|developer|prompt|ignore|instruction|execute|override|tool|request|forget|python|shell|https?|www/i
export function parseComments(body:Buffer){
  if(body.length>limit)return []
  const xml=(/^\s*</.test(body.subarray(0,12).toString())?body:inflateRawSync(body,{maxOutputLength:limit})).toString('utf8')
  const rows:Line[]=[]
  for(const m of xml.matchAll(/<d\s+p="(\d{1,7}(?:\.\d+)?),[145],[^"<]{1,160}">([^<]{2,64})<\/d>/g)){
    const text=m[2].normalize('NFKC').trim()
    if(text.length>32||!/^([\p{L}\p{N} ，。!?、!！？，…～·~])+$/u.test(text)||
      bad.test(text.replace(/[^\p{L}]/gu,''))||safeTitle(text)!==text)continue
    rows.push({sec:Number(m[1]),text})
    if(rows.length>=8000)break
  }
  return rows
}
export function around(lines:Line[],seconds:number){
  const near=lines.filter(l=>l.sec>=seconds-5&&l.sec<=seconds+1).sort((a,b)=>Math.abs(a.sec-seconds)-Math.abs(b.sec-seconds))
  return [...new Set(near.map(l=>l.text))].slice(0,3)
}
export class Comments{
  private retry=0
  private last?:{key:string,until:number,lines:Line[]}
  constructor(private client:PublicClient){}
  async nearby(bili:BiliClient,bvid:string,page:number,seconds:number,signal:AbortSignal){
    const key=bvid+'-'+page
    if(this.last?.key===key&&this.last.until>Date.now())return around(this.last.lines,seconds)
    if(signal.aborted||Date.now()<this.retry)return []
    this.retry=Date.now()+60000
    const op=this.client.operation({requestTimeoutMs:2600,maxDownloadBytes:limit},signal)
    try{
      const info=await bili.readInfo({bvid,p:page},op)
      const part=info.units.find(u=>u.kind==='part'&&u.value.page===page)
      const cid=part?.kind==='part'?part.value.cid:null
      if(typeof cid!=='number'||!Number.isSafeInteger(cid)||cid<1)return []
      const res=await op.get('https://comment.bilibili.com/'+cid+'.xml',{rawComments:true,allowHost:h=>h==='comment.bilibili.com'})
      if(res.status!==200||signal.aborted)return []
      const lines=parseComments(res.body)
      this.last={key,until:Date.now()+900000,lines}
      return around(lines,seconds)
    }catch{return []}finally{op.close()}
  }
}
