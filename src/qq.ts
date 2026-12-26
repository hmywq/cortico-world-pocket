// The host can announce an eager call before delivering its output item.
// Match FIFO per tool and expose only a short-lived, sanitized preview.
const kinds=new Map([['qq_send','发送消息'],['qq_poke','戳一戳'],['qq_qzone','查看动态'],['qq_inbox','查看收件箱']])
export const qqTool=(name:string)=>kinds.has(name)||/^qq_sticker(?:_[a-z0-9_]+)?$/.test(name)
const marker=/\[表情包:(sticker-[a-f0-9]{16}\.(?:webp|png|jpe?g|gif))\]/i
function preview(name:string,args:string){
  try{
    if(args.length>8192)return {}
    const {to,text}=JSON.parse(args)
    const target=typeof to==='string'&&/^group:\d+$/.test(to)?'群聊':
      typeof to==='string'&&/^private:\d+$/.test(to)?'私聊':'QQ'
    if(name!=='qq_send'||typeof text!=='string')return {target}
    if(target!=='群聊'||/验证码|口令|密码|密钥|住址|地址|电话|账号|身份[证證]|私密|token|secret|password|cookie|api.?key|authorization/i.test(text))
      return {target,text:'内容已隐藏'}
    const sticker=text.match(marker)?.[1]
    const clean=text.replace(/\[[^\]\n]*\]/g,'').replace(/(?:https?:\/\/|www\.|[@＠#])\S+/gi,'…')
      .replace(/[\p{N}零〇一二三四五六七八九]{2,}|[a-zA-Z0-9_./:@%+-]+/gu,'…')
      .replace(/[^\p{Script=Han}\p{Extended_Pictographic} ，。？！、～…!?]/gu,'').trim()
    return {target,sticker,text:Array.from(clean).slice(0,30).join('')}
  }catch{return {}}
}
type Cue={name:string,at:number,detail?:ReturnType<typeof preview>,done:boolean}
type Show={kind:string,at:number,done:boolean,until:number}&ReturnType<typeof preview>
export class QqStage {
  private pending:Cue[]=[]
  private running:Cue[]=[]
  private current?:Cue
  private task?:NodeJS.Immediate
  private expiry?:NodeJS.Timeout
  private show?:Show
  constructor(private emit:(show:Show|null)=>void){}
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
      this.show={kind:kinds.get(name)??'整理表情',at,done,...detail,until:at+12000}
      this.expire()
      this.notify(this.show)
    })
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
