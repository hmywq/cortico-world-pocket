import {randomUUID,createHash} from 'node:crypto'
import {crc32} from 'node:zlib'
import {fromBufferPromise} from 'yauzl'
import {z} from 'zod'
import {checkImage} from './album.ts'
import {category,moods} from './sticker-policy.ts'

const MiB=1024*1024
const invalid=()=>Error('只接受真实图片或安全 ZIP，每张不超过 4 MiB，整批最多 100 张、32 MiB')
const imageName=/\.(png|jpe?g|gif|webp)$/i
const name=z.string().trim().min(1).max(240).regex(/^[^\\/:*?"<>|\p{C}]+$/u)
const request=z.discriminatedUnion('op',[
  z.strictObject({op:z.literal('begin'),emotion:z.string().max(16),files:z.array(z.strictObject({
    name,size:z.int().positive().max(32*MiB)
  })).min(1).max(100)}),
  z.strictObject({op:z.literal('chunk'),token:z.uuid(),index:z.int().nonnegative(),offset:z.int().nonnegative(),
    bytes:z.string().min(4).max(512*1024)}),
  z.strictObject({op:z.literal('commit'),token:z.uuid(),confirm:z.literal(true)}),
  z.strictObject({op:z.literal('cancel'),token:z.uuid()})
])
type Input={name:string,size:number,parts:Buffer[],loaded:number}
type Item={name:string,bytes:Buffer}
export type Imported={bytes:Buffer,hash:string,file:string,ext:string,emotion:string,label:string}

function validatePath(path:string){
  if(path.length>500||path.startsWith('/')||/[%][a-f0-9]{2}/i.test(path))throw invalid()
  for(const part of path.normalize('NFKC').replace(/\/$/,'').split('/')){
    if(!name.safeParse(part).success||/[. ]$/.test(part)||/^(?:con|aux|nul|prn|com\d|lpt\d)(?:\.|$)/i.test(part))throw invalid()
  }
}
async function* unpack(item:Item):AsyncGenerator<Item>{
  if(!item.name.toLowerCase().endsWith('.zip')){yield item;return}
  const archive=await fromBufferPromise(item.bytes,{strictFileNames:true,validateEntrySizes:true})
  try{
    if(!archive.entryCount||archive.entryCount>200)throw invalid()
    const paths=new Set<string>()
    for await(const e of archive.eachEntry()){
      const path=e.fileName
      validatePath(path)
      const type=(e.externalFileAttributes>>>16)&0xf000
      if(paths.has(path)||e.isEncrypted()||![0,8].includes(e.compressionMethod)||e.uncompressedSize>4*MiB||
        type&&type!==(path.endsWith('/')?0x4000:0x8000))throw invalid()
      paths.add(path)
      const header=await archive.readLocalFileHeaderPromise(e)
      if(!header.fileName.equals(e.fileNameRaw)||header.compressionMethod!==e.compressionMethod||
        header.generalPurposeBitFlag!==e.generalPurposeBitFlag)throw invalid()
      if(path.endsWith('/')&&!e.uncompressedSize)continue
      if(!imageName.test(path)||!e.uncompressedSize)throw invalid()
      const stream=await archive.openReadStreamPromise(e)
      const chunks:Buffer[]=[]
      let n=0
      for await(const chunk of stream){
        n+=chunk.length
        if(n>e.uncompressedSize)throw invalid()
        chunks.push(chunk)
      }
      const bytes=Buffer.concat(chunks)
      if(n!==e.uncompressedSize||crc32(bytes)!==e.crc32)throw invalid()
      yield {name:path,bytes}
    }
  }finally{archive.close()}
}
async function verify({name,bytes}:Item,chosen:string):Promise<Imported>{
  const ext=name.match(imageName)?.[0].toLowerCase()
  if(!ext||bytes.length>4*MiB||bytes.length<24)throw invalid()
  if(ext==='.gif'){
    if(!/^GIF8[79]a/.test(bytes.toString('latin1',0,6))||bytes.at(-1)!==59)throw invalid()
    const w=bytes.readUInt16LE(6),h=bytes.readUInt16LE(8)
    if(!w||!h||w*h>24000000||Math.max(w,h)>8192)throw invalid()
  }else checkImage(bytes,ext==='.jpg'?'jpeg':ext.slice(1),4*MiB,true)
  // Header limits precede the decoder. Never send user file names or URLs to it.
  const {loadImage}=await import('@napi-rs/canvas')
  const decoded=await loadImage(bytes)
  if(!decoded.width||!decoded.height||decoded.width*decoded.height>24000000)throw invalid()
  const hash=createHash('sha256').update(bytes).digest('hex')
  const parts=name.split('/'),base=parts.pop()!.replace(imageName,'')
  const label=base.replace(/[\p{C}[\]<>]/gu,'').trim().slice(0,16)||'新表情'
  const folder=parts.map(category).reverse().find(m=>moods.includes(m))
  const emotion=chosen==='未知'?folder||chosen:chosen
  return {bytes,hash,file:'sticker-'+hash.slice(0,16)+ext,ext,emotion,label}
}

export class ImportBatch {
  private pending?:{token:string,files:Input[],emotion:string}
  private expiry?:NodeJS.Timeout
  cancel(){clearTimeout(this.expiry);this.pending=undefined}
  async run(arg:unknown,save:(items:Imported[])=>Promise<number>){
    const parsed=request.safeParse(arg)
    if(!parsed.success)throw invalid()
    const a=parsed.data
    if(a.op==='begin'){
      if(!['未知',...moods].includes(a.emotion)||a.files.reduce((sum,f)=>sum+f.size,0)>32*MiB||
        a.files.some(f=>!f.name.toLowerCase().endsWith('.zip')&&(!imageName.test(f.name)||f.size>4*MiB)))throw invalid()
      this.cancel()
      const token=randomUUID()
      this.pending={token,emotion:a.emotion,files:a.files.map(f=>({...f,loaded:0,parts:[]}))}
      this.expiry=setTimeout(()=>this.cancel(),180000).unref()
      return {token}
    }
    const p=this.pending
    if(!p||a.token!==p.token)throw invalid()
    if(a.op==='chunk'){
      const f=p.files[a.index],bytes=Buffer.from(a.bytes,'base64')
      if(!f||a.offset!==f.loaded||f.loaded+bytes.length>f.size||!bytes.length||
        (bytes.length<65536&&f.loaded+bytes.length!==f.size)||bytes.toString('base64')!==a.bytes)throw invalid()
      f.parts.push(bytes);f.loaded+=bytes.length
      return {received:f.loaded}
    }
    this.cancel()
    if(a.op==='cancel')return {cancelled:true}
    const results:Imported[]=[]
    let total=0
    try{
      for(const f of p.files){
        if(f.loaded!==f.size)throw invalid()
        for await(const image of unpack({name:f.name,bytes:Buffer.concat(f.parts)})){
          total+=image.bytes.length
          if(results.length>=100||total>32*MiB)throw invalid()
          results.push(await verify(image,p.emotion))
        }
      }
      if(!results.length)throw invalid()
    }catch{throw invalid()}
    const added=await save(results)
    return {added,skipped:results.length-added}
  }
}
