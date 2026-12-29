import {open,realpath} from 'node:fs/promises'
import {resolve} from 'node:path'
import type {EventEnvelope} from 'cortico/core/types.ts'
import {z} from 'zod'

const id=z.union([z.number().int().positive(),z.string().regex(/^[1-9]\d{0,19}$/)]).transform(String)
const roster=z.object({
  selfId:id.nullish(),groups:z.array(id).max(3000),privates:z.array(id).max(3000),
  convs:z.array(z.object({address:z.string(),label:z.string().nullish(),active:z.boolean().optional(),
    lastMessageAt:z.string().nullish()})).max(6000)
})
export function contacts(raw:unknown){
  const data=roster.parse(raw)
  const lookup=new Map(data.convs.map(c=>[c.address,c]))
  const addresses=new Set([...data.groups.map(n=>'group:'+n),...data.privates.map(n=>'private:'+n)])
  const list=[...addresses].map(address=>{
    const c=lookup.get(address),kind=address.startsWith('group:')?'群聊':'好友'
    return {address,kind,name:c?.label?.trim().slice(0,64)||kind,active:!!c?.active,last:Date.parse(c?.lastMessageAt??'')||0}
  })
  return {account:data.selfId??'',list}
}
export type Contact=ReturnType<typeof contacts>['list'][number]
export type Incoming={address:string,at:number,text:string,key:string}
export function message(e:EventEnvelope,account:string):Incoming[]{
  if(e.type!=='qq.message'||e.source!=='qqbot'||e.origin==='internal'||e.meta?.role==='assistant'||e.meta?.self||
    (e.meta?.selfId!=null&&String(e.meta.selfId)!==account)||
    String(e.meta?.sender)===account||typeof e.text!=='string')return []
  const address=String(e.meta?.conv??e.senderKey),at=Date.parse(e.ts)
  if(!Number.isFinite(at)||!/^(group|private):[1-9]\d{0,19}$/.test(address))return []
  return e.text.slice(0,8192).split(/\n(?=【QQ)/).slice(-20).map((line,i)=>{
    const text=line.replace(/^【QQ[^\n】]{1,256}】\s*/,'').trim()
    const ref=e.meta?.message_id??text.match(/(?:^|[：:\s])#(-?\d+)\s/)?.[1]
    return {address,at,text:text.slice(0,1000),key:ref!=null?'id:'+ref:'cursor:'+e.cursor+':'+i}
  })
}

// Hybrid/active qqbot queues messages before delivering them to the event store.
// Never acknowledge the plugin inbox or follow links. Only project the current account.
export class InboxFile {
  private stamp=''
  async changed(folder:string,account:string){
    const path=resolve(folder,'qqbot-inbox.json')
    try{
      if(await realpath(path)!==path)return
      const f=await open(path,'r')
      try{
        const stat=await f.stat()
        if(!stat.isFile()||stat.nlink!==1||stat.size>16*1024*1024)return
        const stamp=[account,stat.ino,stat.mtimeMs,stat.size].join('/')
        if(this.stamp===stamp)return
        const input=JSON.parse(await f.readFile('utf8'))
        if(input?.version!==1||!Array.isArray(input.items))return
        const entries:Incoming[]=[]
        for(const row of input.items.slice(-3000)){
          const e=row?.event
          if(row?.kind!=='message'||!e||String(row.selfId)!==account||String(e.user_id)===account||
            !Number.isSafeInteger(row.receivedAt)||!Number.isSafeInteger(row.id))continue
          const address=e.message_type==='group'?'group:'+e.group_id:'private:'+e.user_id
          if(row.address!==address)continue
          const body=Array.isArray(e.message)?e.message.map((s:{type?:string,data?:{text?:string}})=>
            s?.type==='text'?String(s.data?.text??''):s?.type==='image'?'[图片]':'[消息]').join(''):e.raw_message
          const name=String(e.sender?.card||e.sender?.nickname||'').slice(0,32)
          entries.push({address,at:row.receivedAt,text:((name?name+'：':'')+String(body||'[消息]')).slice(0,1000),
            key:e.message_id!=null?'id:'+e.message_id:'box:'+row.id+':'+row.receivedAt})
        }
        this.stamp=stamp
        return entries
      }finally{await f.close()}
    }catch{/* Not installed, or between atomic replacements. */}
  }
}
