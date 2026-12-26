// The host can announce an eager call before delivering its output item.
// Match FIFO per tool and expose only a short-lived, sanitized preview.
const kinds=new Map([['qq_send','发送消息'],['qq_poke','戳一戳'],['qq_qzone','查看动态'],['qq_inbox','查看收件箱']])
export const qqTool=(name:string)=>kinds.has(name)||/^qq_sticker(?:_[a-z0-9_]+)?$/.test(name)
const marker=/\[表情包:(sticker-[a-f0-9]{16}\.(?:webp|png|jpe?g|gif))\]/i
const sensitive=/验证码|口令|密码|密钥|住址|地址|电话|手机号码?|账号|身份[证證]|私密|群号|扣扣号|token|secret|password|cookie|api.?key|authorization|qq\s*(?:号|[:：]|\d)/i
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
function preview(name:string,args:string):Preview & {address?:string}{
  try{
    if(args.length>8192)return {}
    const {to,text}=JSON.parse(args)
    const target=typeof to==='string'&&/^group:\d+$/.test(to)?'群聊':
      typeof to==='string'&&/^private:\d+$/.test(to)?'私聊':'QQ'
    const contact={target,address:target==='QQ'?undefined:to}
    if(name!=='qq_send'||typeof text!=='string')return contact
    if(target!=='群聊'||sensitive.test(text))
      return {...contact,text:'内容已隐藏'}
    const sticker=text.match(marker)?.[1]
    const clean=text.replace(/\[[^\]\n]*\]/g,'').replace(/(?:https?:\/\/|www\.|[@＠#])\S+/gi,'…')
      .replace(/[\p{N}零〇一二三四五六七八九]{2,}|[a-zA-Z0-9_./:@%+-]+/gu,'…')
      .replace(/[^\p{Script=Han}\p{Extended_Pictographic} ，。？！、～…!?]/gu,'').trim()
    return {...contact,sticker,text:Array.from(clean).slice(0,30).join('')}
  }catch{return {}}
}
type Cue={name:string,at:number,detail?:ReturnType<typeof preview>,done:boolean}
type Show={kind:string,at:number,done:boolean,until:number,label?:string}&Preview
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
  constructor(private emit:(show:Show|null)=>void,private roster?:(signal:AbortSignal)=>Promise<unknown>){}
  state(){return this.show&&this.show.until>Date.now()?this.show:undefined}
  capture(name:string,args:string){
    const at=Date.now(),detail=preview(name,args)
    const eager=this.running.find(c=>c.name===name&&!c.detail&&at-c.at<2000)
    if(eager){
      eager.detail=detail
      if(eager===this.current)this.schedule()
    }else{
      this.pending.push({name,at,detail,done:false})
      if(this.pending.length>12)this.pending.shift()
      this.expire()
    }
  }
  start(name:string){
    const at=Date.now()
    this.pending=this.pending.filter(c=>at-c.at<10000)
    const i=this.pending.findIndex(c=>c.name===name)
    this.current={name,at,detail:i<0?undefined:this.pending.splice(i,1)[0].detail,done:false}
    this.running.push(this.current)
    this.schedule()
  }
  finish(name:string){
    const i=this.running.findIndex(c=>c.name===name)
    if(i<0)return
    const [cue]=this.running.splice(i,1)
    cue.done=true
    if(cue===this.current)this.schedule()
  }
  clearPending(){this.pending=[]}
  private notify(show:Show|null){
    // A deferred callback runs outside Cortico's synchronous hook guard.
    try{this.emit(show)}catch{/* A failed display must never fail a QQ call. */}
  }
  private schedule(){
    this.task??=setImmediate(()=>{
      this.task=undefined
      const cue=this.current
      if(!cue)return
      const {name,at,done,detail}=cue
      const {address,...safe}=detail??{}
      const label=address&&Date.now()<this.refreshAt?this.names.get(address):undefined
      this.show={kind:kinds.get(name)??'整理表情',at,done,...safe,...(label?{label}:{}),until:at+12000}
      this.expire()
      this.notify(this.show)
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
    this.expiry=setTimeout(()=>this.clear(),Math.max(0,(this.show?.until??Date.now()+12000)-Date.now())).unref()
  }
  clear(){
    clearImmediate(this.task);clearTimeout(this.expiry)
    this.task=undefined;this.current=undefined;this.running=[];this.pending=[]
    const visible=!!this.show
    this.show=undefined
    if(visible)this.notify(null)
  }
}
