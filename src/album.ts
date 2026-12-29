import {createHash,randomUUID} from 'node:crypto'
import {constants} from 'node:fs'
import {lstat,mkdir,open,readdir,realpath,unlink,writeFile} from 'node:fs/promises'
import {extname,join,resolve} from 'node:path'
import type {DatabaseSync} from 'node:sqlite'
import {z} from 'zod'

const limit=4*1024*1024
const wallLimit=6*1024*1024
const invalid=()=>Error('请选择符合大小限制的 PNG、JPEG 或 WebP 普通图片')
export function checkImage(bytes:Buffer,format:string,max=limit,animated=false){
  const n=bytes.length
  if(n<32||n>max)throw invalid()
  let w=0,h=0
  if(format==='png'&&bytes.subarray(0,16).toString('hex')==='89504e470d0a1a0a0000000d49484452'&&
    bytes.subarray(-12).toString('hex')==='0000000049454e44ae426082'&&bytes.includes('IDAT')){
    w=bytes.readUInt32BE(16);h=bytes.readUInt32BE(20)
  }else if(format==='jpeg'&&bytes.readUInt16BE(0)===0xffd8&&bytes.readUInt16BE(n-2)===0xffd9){
    for(let i=2;i+9<n&&bytes[i]===255;){
      if(bytes[i+1]===255){i++;continue}
      const len=bytes.readUInt16BE(i+2)
      if(len<2||i+len+2>n)break
      if([192,193,194].includes(bytes[i+1])&&len>=8){
        h=bytes.readUInt16BE(i+5);w=bytes.readUInt16BE(i+7);break
      }
      i+=len+2
    }
  }else if(format==='webp'&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.readUInt32LE(4)===n-8&&bytes.toString('ascii',8,12)==='WEBP'){
    const type=bytes.toString('ascii',12,16)
    if(type==='VP8X'&&(animated||!(bytes[20]&2))){w=bytes.readUIntLE(24,3)+1;h=bytes.readUIntLE(27,3)+1}
    if(type==='VP8 '&&bytes.readUIntLE(23,3)===0x2a019d){w=bytes.readUInt16LE(26)&16383;h=bytes.readUInt16LE(28)&16383}
    if(type==='VP8L'&&bytes[20]===47){w=(bytes.readUInt32LE(21)&16383)+1;h=((bytes.readUInt32LE(21)>>>14)&16383)+1}
  }
  if(!w||!h||w*h>24000000||Math.max(w,h)>8192)throw invalid()
  return bytes
}
export function readImage(input:string,max=limit){
  if(input.length>Math.ceil(max/3)*4+24)throw invalid()
  const m=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input)
  if(!m)throw invalid()
  const bytes=Buffer.from(m[2],'base64')
  if(bytes.toString('base64')!==m[2])throw invalid()
  return {bytes:checkImage(bytes,m[1],max),format:m[1]}
}
const wall=z.enum(['xingli','mist','aurora','sunset','dust'])
const mode=z.enum(['light','dark'])
export function theme(db:DatabaseSync,input:unknown){
  const a=z.strictObject({mode:mode.optional(),wall:wall.optional(),image:z.string().optional()}).parse(input)
  const old=db.prepare('SELECT mode,wall,image FROM appearance LIMIT 1').get()
  const next={mode:a.mode??old?.mode??'light',wall:a.wall??old?.wall??'xingli',image:a.wall?undefined:old?.image??undefined}
  if(a.image!==undefined){
    if(a.wall)throw invalid()
    readImage(a.image,wallLimit)
    next.wall='custom';next.image=a.image
  }
  if(Object.keys(a).length)db.prepare('INSERT OR REPLACE INTO appearance VALUES(1,?,?,?)').run(next.mode,next.wall,next.image??null)
  return next.image?next:{mode:next.mode,wall:next.wall}
}

type Photo={id:string,source:'视频抓拍'|'生图'|'收藏',at:number}
type Entry=Photo&{file:string,stamp:string,format:string}
const name=/^(snap|keep)-[a-f0-9-]{36}\.(png|jpeg|webp)$/
const safe=/^[\p{L}\p{N}_ -][\p{L}\p{N}_ .()-]{0,155}\.(png|jpe?g|webp)$/iu
const id=z.string().regex(/^[a-f0-9]{32}$/)
const publicPhoto=({id,source,at}:Photo)=>({id,source,at})
export class Album{
  private pending?:{id:string,token:string,expires:number}
  private files=new Map<string,Entry>()
  constructor(private root:string,private gallery?:string){}
  private async folder(external:boolean,create=false){
    const parts=external?this.gallery?.split('/')??[]:['pocket','album']
    if(external&&parts[0]?.toLowerCase()==='pocket'||!parts.length||parts.length>4||parts.some(p=>!/^[-_\p{L}\p{N}]{1,72}$/u.test(p)))throw invalid()
    if(!(await lstat(this.root)).isDirectory())throw invalid()
    let path=await realpath(this.root)
    for(const part of parts){
      path=resolve(path,part)
      if(create)await mkdir(path).catch(e=>{if(e.code!=='EEXIST')throw e})
      if(!(await lstat(path)).isDirectory()||await realpath(path)!==path)throw invalid()
    }
    return path
  }
  private async inspect(dir:string,file:string,external:boolean):Promise<Entry>{
    if(!(external?safe:name).test(file))throw invalid()
    const path=join(dir,file),s=await lstat(path)
    if(!s.isFile()||s.nlink!==1||s.size<32||s.size>limit)throw invalid()
    const stamp=[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join('-')
    const hash=createHash('sha256').update([external,file,stamp].join('/')).digest('hex').slice(0,32)
    return {file,id:hash,stamp,source:external?'生图':file.startsWith('snap-')?'视频抓拍':'收藏',at:Math.floor(s.mtimeMs),format:extname(file).slice(1).toLowerCase().replace(/^jpg$/,'jpeg')}
  }
  private async scan(external:boolean){
    if(external&&!this.gallery)return []
    const dir=await this.folder(external)
    const rows:Entry[]=[]
    const files=(await readdir(dir,{withFileTypes:true})).filter(d=>d.isFile()&&(external?safe:name).test(d.name))
    for(let i=0;i<files.length;i+=16){
      await Promise.all(files.slice(i,i+16).map(async f=>{
        try{rows.push(await this.inspect(dir,f.name,external))}catch{}
      }))
    }
    return rows
  }
  async list(input:unknown){
    const {offset}=z.strictObject({offset:z.number().int().nonnegative().default(0)}).parse(input)
    const rows=(await Promise.all([this.scan(false).catch(()=>[]),this.scan(true).catch(()=>[])])).flat().sort((a,b)=>b.at-a.at)
    this.files=new Map(rows.map(r=>[r.id,r]))
    return {total:rows.length,items:rows.slice(offset,offset+12).map(publicPhoto)}
  }
  async add(bytes:Buffer,format='jpeg',snap=true){
    if(!['png','jpeg','webp'].includes(format))throw invalid()
    checkImage(bytes,format)
    const dir=await this.folder(false,true)
    const file=(snap?'snap-':'keep-')+randomUUID()+'.'+format
    await writeFile(join(dir,file),bytes,{flag:'wx',mode:0o600})
    const entry=await this.inspect(dir,file,false)
    this.files.set(entry.id,entry)
    return publicPhoto(entry)
  }
  private async lookup(key:unknown){
    const value=id.parse(key)
    if(!this.files.has(value))await this.list({})
    const f=this.files.get(value)
    if(!f)throw Error('图片已变动，请刷新相册')
    const external=f.source==='生图',dir=await this.folder(external)
    if((await this.inspect(dir,f.file,external)).id!==value)throw invalid()
    return {f,path:join(dir,f.file)}
  }
  async photo(key:unknown){
    const {f,path}=await this.lookup(key)
    const file=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0))
    try{
      const s=await file.stat()
      if(!s.isFile()||s.nlink!==1||[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join('-')!==f.stamp||await realpath(path)!==path)throw invalid()
      const data=Buffer.alloc(s.size)
      if((await file.read(data)).bytesRead!==data.length)throw invalid()
      return {...publicPhoto(f),image:'data:image/'+f.format+';base64,'+checkImage(data,f.format).toString('base64')}
    }finally{await file.close()}
  }
  async prepare(key:unknown){
    const {f}=await this.lookup(key)
    if(f.source==='生图')throw Error('外部图库只读')
    return this.pending={id:f.id,token:randomUUID(),expires:Date.now()+90000}
  }
  cancel(){this.pending=undefined}
  async remove(input:unknown){
    const pending=this.pending;this.cancel()
    const a=z.strictObject({token:z.string(),confirm:z.literal(true)}).parse(input)
    if(!pending||a.token!==pending.token||pending.expires<=Date.now())throw Error('请重新确认删除')
    const {path,f}=await this.lookup(pending.id)
    if(f.source==='生图')throw Error('外部图库只读')
    await unlink(path)
    this.files.delete(f.id)
    return {removed:f.id}
  }
}
