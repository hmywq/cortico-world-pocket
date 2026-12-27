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
const marker=/\[(?:表情包|图片):((?:sticker|image)-[a-f0-9]{16}\.(?:webp|png|jpe?g|gif))\]/i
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
function preview(name:string,args:string,hidePrivate:boolean):Preview & {address?:string,kind?:string}{
  try{
    if(args.length>8192)return {}
    const {to,action,file,content,text}=JSON.parse(args)
    const kind=actions.get(name)?.get(action)
    if(actions.has(name)&&!kind)return {}
    if(name==='qq_reminder')return {kind}
    if(name==='qq_image')return {kind,sticker:typeof file==='string'&&/^image-[a-f0-9]{16}\.(?:webp|png|jpe?g|gif)$/i.test(file)?file:undefined}
    const target=typeof to==='string'&&/^group:\d+$/.test(to)?'群聊':
      typeof to==='string'&&/^private:\d+$/.test(to)?'私聊':'QQ'
    if(target==='私聊'&&hidePrivate)return {target,text:'内容已隐藏'}
    const contact={kind,target,address:target==='QQ'?undefined:to}
    const raw=name==='qq_qzone'?content:name==='qq_send'?text:undefined
    if(typeof raw!=='string')return contact
    if(name==='qq_send'&&target==='QQ')return {target,text:'内容已隐藏'}
    const normalized=raw.normalize('NFKC').replace(/\p{Cf}/gu,'')
    const sticker=normalized.match(marker)?.[1]
    const body=normalized.replace(/\[(?:图片|表情包):[^\]\n]*\]/g,'')
    if(sensitive.test(body.replace(/\s/g,''))||/[\d零〇一二三四五六七八九幺]{7,}/.test(body.replace(/[\s.()+-]/g,'')))
      return {...contact,text:'内容已隐藏'}
    const clean=body.replace(/\[[^\]\n]{0,200}\]/g,'').replace(/(?:[a-z]{2,12}:\/\/|www\.|[\w.-]{1,128}\.[a-z]{2,}\b|[\w.+-]{0,64}@|#)\S*/gi,'…')
      .replace(/[\p{N}零〇一二三四五六七八九]{2,}|[a-zA-Z0-9_./:@%+-]{16,}/gu,'…')
      .replace(/[^\p{Script=Han}\p{Extended_Pictographic}a-zA-Z ,，。？！、～…!?]/gu,'').trim()
    return {...contact,sticker,text:Array.from(clean).slice(0,30).join('')}
  }catch{return {}}
}
type Cue={name:string,at:number,detail?:ReturnType<typeof preview>,done:boolean,until:number,app:'qq'|'clock'}
const interactive=(cue:Cue)=>kinds.has(cue.name)||!!cue.detail?.kind
type Show={kind:string,at:number,done:boolean,until:number,label?:string,app:'qq'|'clock'}&Preview
export class QqStage {
  private pending:Pick<Cue,'name'|'at'|'detail'>[]=[]
  private running:Cue[]=[]
  private current?:Cue
  private task?:NodeJS.Immediate
  private expiry?:NodeJS.Timeout
  private show?:Show
  private names=new Map<string,string>()
  private refreshAt=0
  private loading?:AbortController
  constructor(private emit:(show:Show|null,opening:boolean)=>void,private roster?:(signal:AbortSignal)=>Promise<unknown>){}
  state(){return this.show&&this.show.until>Date.now()?this.show:undefined}
  capture(name:string,args:string,hidePrivate=false){
    const at=Date.now(),detail=preview(name,args,hidePrivate)
    const eager=this.running.find(c=>c.name===name&&!c.detail&&at-c.at<2000)
    if(eager){
      eager.detail=detail
      if(eager===this.current||actions.has(name)&&eager.at>=(this.current?.at??0))this.present(eager)
    }else{
      this.pending.push({name,at,detail})
      if(this.pending.length>12)this.pending.shift()
      this.expire()
    }
  }
  start(name:string,app:Cue['app']='qq'){
    const at=Date.now()
    this.pending=this.pending.filter(c=>at-c.at<10000)
    const i=this.pending.findIndex(c=>c.name===name)
    const cue={name,app,at,detail:i<0?undefined:this.pending.splice(i,1)[0].detail,done:false,until:at+stay}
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
    if(this.current&&interactive(cue)&&(cue===this.current||this.current.done)){
      this.current.until=Date.now()+stay
      this.schedule()
    }
  }
  clearPending(){this.pending=[]}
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
      const {name,app,at,done,detail,until}=cue
      const {address,kind,...safe}=detail??{}
      const label=address&&Date.now()<this.refreshAt?this.names.get(address):undefined
      const opening=this.show?.at!==at
      this.show={kind:kind??kinds.get(name)!,app,at,done,...safe,...(label?{label}:{}),until}
      this.expire()
      this.notify(this.show,opening)
      if(address&&this.current===cue)void this.refresh()
    })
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
    this.names.clear();this.clear()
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
