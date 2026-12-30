import {z} from 'zod'
import {PublicClient} from './surf/network.ts'
import {readImage} from './album.ts'

export const trackId=z.string().regex(/^(?:BV[A-Za-z0-9]{10}|ne:[1-9]\d{0,14}|local:[a-f0-9]{24})$/)
const track=z.object({bvid:trackId,title:z.string().min(1).max(160),author:z.string().max(100),duration:z.string().max(15),
  artwork:z.string().max(400).optional(),restricted:z.boolean().optional()})
export type Track=z.infer<typeof track>
export const normal=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
export const terms=(q:string)=>q.split(/[\s·《》-]+/).map(normal).filter(Boolean)
const notSong=/教程|教学|翻弹|伴奏|纯人声提取|合集|串烧|盘点|解说|歌单|小时|鬼畜|二创|整活|串讲|混剪|剪辑|填词|恶搞|吐槽|游戏实况|reaction|访谈|翻译|考古|karaoke|playlist|instrumental|修复版?对比|故事背景|解析|扒谱|卡点|仿唱|时隔|爷青回|听说|变速|加速|慢速|remix|ai翻唱/
export function rank(q:string,items:unknown[]){
  const words=terms(q)
  const found=new Map<string,Track&{score:number}>()
  for(const row of items){
    const result=track.safeParse(row)
    if(!result.success||!result.data.bvid.startsWith('BV'))continue
    const t=result.data,title=normal(t.title),author=normal(t.author)
    if(!words.length||!words.every(word=>title.includes(word)||author.includes(word))||!words.some(word=>title.includes(word)))continue
    const seconds=t.duration.split(':').reduce((acc,v)=>acc*60+Number(v),0)
    if(notSong.test(title)||!Number.isFinite(seconds)||seconds<45||seconds>720)continue
    const score=(title===normal(q)?18:0)+(/原唱|官方|official|完整版/.test(title+author)?32:0)+
      (/mv|musicvideo/.test(title)?16:0)+(/翻唱|cover/.test(title)?-28:0)+
      (seconds>=90&&seconds<=480?14:-8)+words.filter(x=>author.includes(x)).length*6
    if(!found.has(t.bvid))found.set(t.bvid,{...t,score})
  }
  return [...found.values()].sort((a,b)=>b.score-a.score).slice(0,12).map(({score,...t})=>t)
}

const cloud=z.object({id:z.int().positive(),name:z.string(),ar:z.array(z.object({name:z.string()})),
  dt:z.int().positive(),al:z.object({picUrl:z.string().optional()}).optional(),fee:z.number().optional(),
  privilege:z.object({st:z.number().optional(),pl:z.number().optional()}).optional()})
const art=/^https:\/\/p\d+\.music\.126\.net\/[a-zA-Z0-9/_=-]+\.(?:png|jpg|jpeg|webp)$/
export function parseSongs(q:string,input:unknown){
  const words=terms(q),out=new Map<string,Track>()
  for(const raw of Array.isArray(input)?input:[]){
    const a=cloud.safeParse(raw).data
    if(!a)continue
    const title=a.name.trim().slice(0,100),author=a.ar.map(i=>i.name).join(' / ').slice(0,80)
    const song=normal(title.split(/[(（【]/)[0]),singer=normal(author)
    if(!song||!singer||!words.length||!words.every(w=>song.includes(w)||singer.includes(w)||normal(title).includes(w)&&!/(?:原唱|翻自|翻唱|cover)/i.test(title)))continue
    const sec=Math.floor(a.dt/1000),pic=a.al?.picUrl?.replace(/^http:/,'https:')
    const key=normal(title)+' '+singer
    if(!out.has(key))out.set(key,{title,author,bvid:'ne:'+a.id,duration:Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'),
      artwork:pic&&art.test(pic)?pic:undefined,restricted:[1,4].includes(a.fee??0)||(a.privilege?.st??0)<0||a.privilege?.pl===0})
  }
  return [...out.values()].sort((a,b)=>Number(words.includes(normal(b.title)))-Number(words.includes(normal(a.title)))).slice(0,12)
}
export function parseLyrics(text:string){
  const limit=500,lines:{start:number,line:string}[]=[]
  for(const raw of text.split('\n',limit)){
    let body=raw.trim()
    const starts:number[]=[]
    // 只展开行首连续的时间戳，展开后的总句数也受限。
    while(body.startsWith('[')){
      const m=/^\[(\d{1,3}):([0-5]?\d(?:\.\d+)?)\]\s*/.exec(body)
      if(!m)break
      if(lines.length+starts.length<limit)starts.push(Number(m[1])*60+Number(m[2]))
      body=body.slice(m[0].length)
    }
    if(!starts.length||!body||/^(?:\[[a-z]+:[^\]]*\]\s*)+$/i.test(body))continue
    const line=body.slice(0,90)
    for(const start of starts)lines.push({start,line})
    if(lines.length===limit)break
  }
  lines.sort((a,b)=>a.start-b.start)
  return lines.map((l,i)=>({...l,end:lines[i+1]?.start??l.start+6}))
}

export class SongSource{
  constructor(private client=new PublicClient()){}
  private async json(path:string,signal:AbortSignal){
    const op=this.client.operation({requestTimeoutMs:4400,maxDownloadBytes:1200000},signal)
    try{
      const r=await op.get('https://music.163.com/api/'+path,{allowHost:h=>h==='music.163.com',headers:{referer:'https://music.163.com/'}})
      if(r.status!==200)throw Error('曲库暂时不可用')
      const data=JSON.parse(r.body.toString())
      if(data.code!==200)throw Error('曲库暂时不可用')
      return data
    }finally{op.close()}
  }
  async search(q:string,signal:AbortSignal){
    const d=await this.json('cloudsearch/pc?type=1&limit=24&offset=0&s='+encodeURIComponent(q),signal)
    return parseSongs(q,d.result?.songs)
  }
  async cover(t:Track,signal:AbortSignal){
    if(!t.artwork||!art.test(t.artwork))return ''
    const o=this.client.operation({requestTimeoutMs:3000,maxDownloadBytes:320000},signal)
    try{
      const r=await o.get(t.artwork+'?param=240y240',{allowHost:h=>/^p\d+\.music\.126\.net$/.test(h)})
      const mime=r.headers['content-type']?.split(';')[0]?.toLowerCase().replace(/^image\/jpg$/,'image/jpeg')
      if(r.status!==200||!/^image\/(?:png|jpeg|webp)$/.test(mime))return ''
      const data='data:'+mime+';base64,'+r.body.toString('base64')
      readImage(data);return data
    }finally{o.close()}
  }
  async lyrics(id:string,signal:AbortSignal){
    if(!/^ne:[1-9]\d{0,14}$/.test(id))return []
    const data=await this.json('song/lyric?lv=1&tv=-1&kv=-1&id='+id.slice(3),signal)
    return parseLyrics(String(data.lrc?.lyric??''))
  }
}
