import {labels,safeTitle,type Activity} from './footprint.ts'

// Render only short, local labels. The manifest supplies attribution, never evidence of current use.
const verbs=new Map(Object.entries({
  read:'查看',view:'查看',search:'搜索',list:'查看列表',open:'打开',browse:'浏览',play:'播放',
  vote:'投票',match:'匹配',message:'发言',end_speech:'结束发言',send:'发送',act:'行动',
  move:'移动',click:'点击',scroll:'滚动',drag:'拖动',type:'输入',key:'按键',screenshot:'查看屏幕',
  windows:'查看窗口',focus:'切换窗口',wait:'等待',write:'写入',edit:'编辑',save:'保存',walk:'散步'
}))
const cleanLabel=(s:unknown)=>typeof s==='string'&&s.length<=24&&/^[\p{L}\p{N} ·-]+$/u.test(s)?safeTitle(s):''
function action(name:string,raw?:string){
  if(raw&&raw.length<=8192){
    try{
      const a=JSON.parse(raw)
      const word=verbs.get(a?.action)??verbs.get(a?.op)
      if(word)return word
    }catch{/* Incomplete arguments carry no detail. */}
  }
  return verbs.get(name.split('_').at(-1)!)??''
}

export class WorldActivity {
  private owners=new Map<string,string>()
  private running:string[]=[]
  private recent?:{name:string,label:string,at:number}
  private timer?:NodeJS.Timeout
  private until=0
  constructor(private changed:()=>void){}
  directory(rows:unknown){
    this.owners.clear()
    if(!Array.isArray(rows))return
    for(const row of rows.slice(0,256)){
      if(row?.status!=='active'||row.visible===false||row.id==='pocket'||!Array.isArray(row.tools))continue
      const label=cleanLabel(row.label)
      if(!label)continue
      for(const tool of row.tools.slice(0,256)){
        if(typeof tool==='string'&&/^[\w.:-]{1,100}$/.test(tool))this.owners.set(tool,this.owners.has(tool)?'':label)
      }
    }
  }
  private label(name:string,kind?:Activity,raw?:string){
    const desktop=name.startsWith('pet_cua_')
    const owner=desktop?'电脑':kind?labels[kind]:this.owners.get(name)
    if(!owner)return ''
    return [owner,action(name,raw)].filter(Boolean).join(' · ')
  }
  observe(name:string,kind?:Activity,raw?:string){
    this.recent={name,label:this.label(name,kind,raw),at:Date.now()}
    this.hold()
  }
  phase(running:string[]){
    const name=running.at(-1),previous=this.running.at(-1)
    this.running=running
    if(!name&&!previous)return
    if(name&&(this.recent?.name!==name||!previous&&Date.now()-this.recent.at>2000))this.recent={name,label:this.label(name),at:Date.now()}
    if(!name&&this.recent)this.recent.at=Date.now()
    this.hold()
  }
  private hold(){
    this.until=Date.now()+120000
    clearTimeout(this.timer)
    if(!this.running.length)this.timer=setTimeout(()=>{
      this.recent=undefined
      this.changed()
    },20000).unref()
    this.changed()
  }
  get busy(){return !!this.running.length||Date.now()<this.until}
  get summary(){
    const entry=this.recent
    if(!entry?.label)return ''
    if(this.running.includes(entry.name))return entry.label
    return Date.now()-entry.at<20000?'刚刚 · '+entry.label:''
  }
  reset(){
    clearTimeout(this.timer)
    this.running=[];this.recent=undefined;this.until=0;this.owners.clear()
  }
}
