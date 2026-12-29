import type {EventEnvelope,WorldHost} from 'cortico/core/types.ts'

// The host can announce an eager call before delivering its output item.
// Match FIFO per tool and expose only a short-lived, sanitized preview.
const stay=28000
const kinds=new Map([['qq_send','发送消息'],['qq_poke','戳一戳'],['qq_forward_by_id','合并转发']])
const actions=new Map([
  ['qq_qzone',new Map([['post','发布动态'],['reply','回复动态']])],
  ['qq_image',new Map([['save','选取图片'],['send','发送图片']])],
  ['qq_reminder',new Map([['add','设置提醒'],['cancel','取消提醒']])]
])
export const qqTool=(name:string)=>kinds.has(name)||actions.has(name)
const marker=/\[(?:表情包|图片)[:：]((?:sticker|image)-[a-f0-9]{16}\.(?:webp|png|jpe?g|gif))\]/i
const sensitive=/验证码|校验码|动态码|口令|密码|密钥|私钥|住址|地址|住在|电话|手机号|账号|身份[证證]|私密|群号|扣扣号|token|secret|password|cookie|api.?key|authorization|otp|qq\s*(?:号|[:：]|\d)/i
function labels(data:unknown){
  const rows=(data as {convs?:unknown})?.convs
  if(!Array.isArray(rows))throw Error('未取得名单')
  const names=new Map<string,string>()
  for(const row of rows.slice(0,3000)){
    if(typeof row?.address!=='string'||!/^(?:group|private):\d{1,20}$/.test(row.address)||typeof row.label!=='string'||row.label.length>160)continue
    const name=row.label.normalize('NFKC')
    if(sensitive.test(name)||/https?:|www\.|@|[\p{Cc}\p{Cf}]|[零〇一二三四五六七八九幺]{3}/iu.test(name))continue
    const safe=name.replace(/[^\p{Script=Han}a-zA-Z\p{Extended_Pictographic}·]+/gu,' ').trim()
    if(!/[\p{Script=Han}a-zA-Z\p{Extended_Pictographic}]/u.test(safe)||/^(?:[a-z]{20,}|qq|群|群聊|私聊|group|private)$/i.test(safe))continue
    const chars=Array.from(safe)
    names.set(row.address,chars.length>12?chars.slice(0,11).join('')+'…':safe)
  }
  return names
}
type Preview={target?:string,sticker?:string,text?:string}
type Detail=Preview & {address?:string,kind?:string}
function preview(name:string,args:string,hidePrivate:boolean,partial=false):Detail{
  try{
    if(args.length>8192)return {}
    let data
    try{data=JSON.parse(args)}
    catch{
      if(!partial)return {}
      // A complete "to" may arrive before "text". Never close an unfinished recipient.
      try{data=JSON.parse(args.trimEnd().replace(/,$/,'')+'}')}
      catch{
        data=JSON.parse(args+'"}')
        if(Object.keys(data).at(-1)!=='text')return {}
      }
    }
    const {to,action,file,content,text}=data
    const kind=actions.get(name)?.get(action)
    if(actions.has(name)&&!kind)return {}
    if(name==='qq_reminder')return {kind}
    const target=typeof to==='string'&&/^group:\d{1,20}$/.test(to)?'群聊':
      typeof to==='string'&&/^private:\d{1,20}$/.test(to)?'私聊':'QQ'
    if(partial&&target==='QQ')return {}
    if(hidePrivate&&(target==='私聊'||(name==='qq_image'&&target!=='群聊')))return {kind,target,text:'内容已隐藏'}
    if(name==='qq_image')return {kind,sticker:typeof file==='string'&&/^image-[a-f0-9]{16}\.(?:webp|png|jpe?g|gif)$/i.test(file)?file:undefined}
    const contact={kind,target,address:target==='QQ'?undefined:to}
    const raw=name==='qq_qzone'?content:name==='qq_send'?text:undefined
    if(typeof raw!=='string')return contact
    if(name==='qq_send'&&target==='QQ')return {target,text:'内容已隐藏'}
    return {...contact,...sanitize(raw,partial)}
  }catch{return {}}
}
function sanitize(raw:string,partial=false){
  // Preserve punctuation on screen. Inspect the full normalized message before clipping.
  let body=raw.replace(/\p{Cf}/gu,'').replace(/[^，？！：；（）～…]+/gu,s=>s.normalize('NFKC'))
  if(partial)body=body.replace(/\[[^\]]*$/u,'')
  const sticker=body.match(marker)?.[1]
  body=body.replace(/\[(?:图片|表情包)[:：][^\]\n]*\]/g,'')
  const check=body.normalize('NFKC').replace(/\s/g,'')
  const number=/[\p{Nd}零〇一二三四五六七八九幺]{7,}/u
  if(sensitive.test(check)||/[a-z]{2,12}:\/\/|www\.|[\w.-]{1,128}\.[a-z]{2,}\b|[\w.+-]@/i.test(check)||
    number.test(check.replace(/[.()+\p{Pd}]/gu,'')))return {text:'内容已隐藏'}
  if(partial)body=body.replace(/[a-zA-Z0-9_./:@%+-]+$/u,'')
  const clean=body.replace(/\[[^\]\n]{0,200}\]/g,'').replace(/[@#]\S*/g,'…')
    .replace(/[a-zA-Z0-9_./:@%+-]{16,}/g,'…')
    .replace(/[^\p{Script=Han}\p{Extended_Pictographic}a-zA-Z0-9 ,.:;()，。？！、：；「」『』（）“”‘’《》—～…!?-]/gu,'').trim()
  // Stripped tags or symbols may have joined two fragments of a number.
  if(number.test(clean.replace(/[\s.()+（）\p{Pd}]/gu,'')))return {text:'内容已隐藏'}
  const chars=Array.from(clean)
  return {sticker,text:chars.length>240?chars.slice(0,240).join('')+'…':clean}
}
type Bubble={side:'left'|'right',text:string,sticker?:string}
type Timed={at:number,bubble:Bubble}
function incoming(e:EventEnvelope,address:string):Timed[]{
  if(e.source!=='qqbot'||e.type!=='qq.message'||e.origin==='internal'||e.meta?.self||e.meta?.role==='assistant'||
    (e.meta?.conv??e.senderKey)!==address||typeof e.text!=='string'||e.text.length>8192)return []
  const at=Date.parse(e.ts)
  if(!Number.isFinite(at))return []
  return e.text.split(/\n(?=【QQ)/).slice(-5).flatMap(line=>{
    const body=line.replace(/^【QQ[^\n】]{1,256}】(?:[^\n]{0,100}?[（(]QQ[:：]\s*\d+[)）])?\s*[:：]?\s*/,'').replace(/^#-?\d+\s*/,'')
    if(body.startsWith('【QQ'))return []
    const safe=sanitize(body)
    const text=safe.text||(safe.sticker?'[图片]':'')
    return text?[{at,bubble:{side:'left' as const,text}}]:[]
  })
}
type Cue={name:string,at:number,detail?:Detail,done:boolean,until:number,app:'qq'|'clock',
  stream?:{id:string,raw?:string,hidePrivate:boolean},draft?:boolean,conversation?:string,history?:Bubble[]}
const interactive=(cue:Cue)=>kinds.has(cue.name)||!!cue.detail?.kind
type Show={kind:string,at:number,done:boolean,until:number,label?:string,app:'qq'|'clock',draft:boolean,history?:Bubble[]}&Preview
export class QqStage {
  private pending:Cue[]=[]
  private running:Cue[]=[]
  private current?:Cue
  private task?:NodeJS.Immediate
  private expiry?:NodeJS.Timeout
  private show?:Show
  private names=new Map<string,string>()
  private refreshAt=0
  private loading?:AbortController
  private recent:(Timed&{address:string,cue:Cue})[]=[]
  constructor(private emit:(show:Show|null,opening:boolean)=>void,private roster?:(signal:AbortSignal)=>Promise<unknown>,
    private host?:()=>WorldHost|undefined){}
  state(){return this.show&&this.show.until>Date.now()?this.show:undefined}
  begin(name:string,id:string,raw:string,hidePrivate=true){
    if(!kinds.has(name)||!id||this.pending.length>=12)return
    const at=Date.now()
    const cue:Cue={name,app:'qq',at,done:false,until:at+10000,draft:true,stream:{id,raw:raw.length<=8192?raw:undefined,hidePrivate}}
    this.pending.push(cue)
    this.present(cue)
  }
  delta(id:string,part:string){
    if(!id||!part)return
    const cue=this.pending.find(c=>c.stream?.id===id)??this.running.find(c=>c.stream?.id===id)
    if(cue?.stream?.raw===undefined||cue.name!=='qq_send')return
    if(cue.stream.raw.length+part.length>8192){
      cue.stream.raw=undefined
      cue.detail=undefined
      if(cue===this.current)this.schedule()
      return
    }
    cue.stream.raw+=part
    cue.until=Date.now()+10000
    if(cue===this.current)this.schedule()
  }
  capture(name:string,args:string,hidePrivate=true,id=''){
    const at=Date.now(),detail=preview(name,args,hidePrivate)
    const streamed=(c:Cue)=>c.name===name&&c.stream&&(!id||c.stream.id===id)
    const cue=this.pending.find(streamed)??this.running.find(streamed)
    if(cue){
      cue.stream=undefined;cue.detail=detail
      cue.draft=this.pending.includes(cue)
      cue.until=at+(cue.draft?10000:stay)
      if(this.current===cue)this.schedule()
      return
    }
    const eager=this.running.find(c=>c.name===name&&!c.detail&&at-c.at<2000)
    if(eager){
      eager.detail=detail
      if(eager===this.current||actions.has(name)&&eager.at>=(this.current?.at??0))this.present(eager)
    }else{
      this.pending.push({name,at,detail,done:false,app:'qq',until:at+10000})
      if(this.pending.length>12)this.pending.shift()
      this.expire()
    }
  }
  start(name:string,app:Cue['app']='qq'){
    const at=Date.now()
    this.pending=this.pending.filter(c=>c.until>at)
    const i=this.pending.findIndex(c=>c.name===name)
    const cue:Cue=i<0?{name,app,at,done:false,until:at+stay}:this.pending.splice(i,1)[0]
    cue.app=app;cue.draft=!!cue.stream;cue.until=at+stay
    this.running.push(cue)
    this.present(cue)
  }
  private present(cue:Cue){
    // Mixed read/write tools wait for their action, never flashing a window on list/status.
    if(!interactive(cue))return
    this.current=cue
    this.schedule()
  }
  finish(name:string){
    const i=this.running.findIndex(c=>c.name===name)
    if(i<0)return
    const [cue]=this.running.splice(i,1)
    cue.done=true
    const {address,text,sticker}=cue.detail??{}
    if(name==='qq_send'&&!cue.draft&&address&&(text||sticker)){
      const bubble:Bubble={side:'right',text:text||''}
      if(sticker?.startsWith('sticker-'))bubble.sticker=sticker
      else if(sticker)bubble.text+='[图片]'
      this.recent.push({address,at:Date.now(),cue,bubble})
      if(this.recent.length>30)this.recent.shift()
    }
    if(this.current&&interactive(cue)&&(cue===this.current||this.current.done)){
      this.current.until=Date.now()+stay
      this.schedule()
    }
  }
  clearPending(){
    this.pending=[]
    if(this.current?.draft&&!this.running.includes(this.current))this.clear()
  }
  private notify(show:Show|null,opening=false){
    // A deferred callback runs outside Cortico's synchronous hook guard.
    try{this.emit(show,opening)}catch{/* A failed display must never fail a QQ call. */}
  }
  private schedule(){
    clearTimeout(this.expiry)
    this.task??=setImmediate(()=>{
      this.task=undefined
      const cue=this.current
      if(!cue)return
      if(cue.stream?.raw){
        const partial=preview(cue.name,cue.stream.raw,cue.stream.hidePrivate,true)
        if(partial.target)cue.detail=partial
      }
      const {name,app,at,done,detail,until}=cue
      const {address,kind,...safe}=detail??{}
      const label=address&&Date.now()<this.refreshAt?this.names.get(address):undefined
      const opening=this.show?.at!==at
      const changed=address!==cue.conversation
      if(changed){cue.conversation=address;cue.history=undefined}
      this.show={kind:kind??kinds.get(name)!,app,at,done,draft:!!cue.draft,...safe,...(label?{label}:{}),until,
        ...(cue.history?.length?{history:cue.history}:{})}
      this.expire()
      this.notify(this.show,opening)
      if(address&&this.current===cue&&changed){
        void this.refresh()
        void this.context(cue,address)
      }
    })
  }
  private async context(cue:Cue,address:string){
    const rows=new Map<number,EventEnvelope>()
    try{
      const host=this.host?.()
      const store=host?.storeAsync??host?.store
      if(store){
        // Prefer the indexed conversation. Some qqbot versions only set meta.conv.
        for(const e of await store.range({source:'qqbot',senderKey:address,limit:12}))rows.set(e.cursor,e)
        if([...rows.values()].filter(e=>incoming(e,address).length).length<5&&this.current===cue){
          for(const e of await store.range({source:'qqbot',limit:24}))if(e.meta?.conv===address)rows.set(e.cursor,e)
        }
      }
    }catch{/* No event store in an isolated panel. */}
    if(this.current!==cue||cue.conversation!==address||!this.show)return
    const right=this.recent.filter(r=>r.cue!==cue&&r.address===address&&Date.now()-r.at<30*60*1000)
    cue.history=[...Array.from(rows.values()).flatMap(e=>incoming(e,address)),...right]
      .sort((a,b)=>a.at-b.at).slice(-5).map(r=>r.bubble)
    if(cue.history.length&&!this.task){
      this.show={...this.show,history:cue.history}
      this.notify(this.show)
    }
  }
  private async refresh(){
    if(!this.roster||this.loading||Date.now()<this.refreshAt)return
    const job=this.loading=new AbortController()
    this.names.clear()
    try{
      const data=await this.roster(job.signal)
      if(job.signal.aborted)return
      this.names=labels(data)
      this.refreshAt=Date.now()+300000
      const show=this.state(),address=this.current?.detail?.address
      const label=address&&this.names.get(address)
      if(label&&show&&show.at===this.current?.at&&!this.task){
        this.show={...show,label}
        this.notify(this.show)
      }
    }catch{if(!job.signal.aborted)this.refreshAt=Date.now()+30000}
    finally{if(this.loading===job)this.loading=undefined}
  }
  stop(){
    this.loading?.abort();this.loading=undefined;this.refreshAt=0
    this.names.clear();this.recent=[];this.clear()
  }
  private expire(){
    clearTimeout(this.expiry)
    if(!this.show){
      this.expiry=setTimeout(()=>this.clearPending(),10000).unref()
      return
    }
    // Keep the current bubble alive during long or overlapping calls. A disconnected
    // panel still has a finite local deadline if no further updates reach it.
    const busy=this.running.some(interactive)
    this.expiry=setTimeout(()=>{
      if(!busy||!this.current)return this.clear()
      this.current.until=Date.now()+stay
      this.schedule()
    },Math.max(0,this.show.until-Date.now()-(busy?6000:0))).unref()
  }
  clear(){
    clearImmediate(this.task);clearTimeout(this.expiry)
    this.task=undefined;this.current=undefined;this.running=[];this.pending=[]
    const visible=!!this.show
    this.show=undefined
    if(visible)this.notify(null)
  }
}
