import {lstat,mkdir,open,readdir,realpath,rename,unlink} from 'node:fs/promises'
import {createWriteStream} from 'node:fs'
import {basename,dirname,extname,isAbsolute,join,parse,relative,resolve,sep} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {Transform} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import type {IncomingMessage,ServerResponse} from 'node:http'
import type {Shelf} from './shelf.ts'

const types:Record<string,string>={'.mp4':'video/mp4','.m4v':'video/mp4','.webm':'video/webm',
  '.ogv':'video/ogg','.ogg':'video/ogg','.mkv':'video/x-matroska','.mov':'video/quicktime'}
const audioTypes:Record<string,string>={'.mp3':'audio/mpeg','.m4a':'audio/mp4','.wav':'audio/wav','.flac':'audio/flac','.ogg':'audio/ogg'}
const ext=(name:string)=>extname(name).toLowerCase()
export type Film={id:string,title:string,type:'local'|'direct'|'bili'|'site',url?:string,bvid?:string,page?:number}
type Entry={root:string,path:string,stamp:string,film:Film}
type Folder={id:string,path:string}
const invalid=()=>Error('只能读取已授权目录里的普通视频文件')
const key=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,24)
async function directory(input:string){
  if(!isAbsolute(input)||input.startsWith('\\\\')||input.startsWith('//'))throw invalid()
  const full=resolve(input)
  let part=parse(full).root
  if(full===part)throw invalid()
  for(const child of full.slice(part.length).split(sep)){
    part=join(part,child)
    const meta=await lstat(part)
    if(!meta.isDirectory()||meta.isSymbolicLink())throw invalid()
  }
  if(relative(full,await realpath(full)))throw invalid()
  return full
}
async function check(root:string,file:string,formats=types){
  const sub=relative(root,file)
  if(!sub||isAbsolute(sub)||sub.startsWith('..'+sep)||sub.includes(':')||!formats[ext(file)])throw invalid()
  await directory(dirname(file))
  if(relative(file,await realpath(file)))throw invalid()
  const info=await lstat(file,{bigint:true})
  if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1n||info.size<=0n)throw invalid()
  return info
}
const stamp=(s:{dev:bigint,ino:bigint,size:bigint,mtimeNs:bigint})=>[s.dev,s.ino,s.size,s.mtimeNs].join(':')
export function byteRange(range:string|undefined,size:number){
  if(!range)return {start:0,end:size-1}
  const m=/^bytes=(\d*)-(\d*)$/.exec(range)
  if(!m||(!m[1]&&!m[2]))return
  const first=Number(m[1]),last=Number(m[2])
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last))return
  const start=m[1]?first:Math.max(0,size-last)
  const end=m[1]&&m[2]?Math.min(last,size-1):size-1
  if(start<=end&&start<size)return {start,end}
}
export class Library {
  private entries=new Map<string,Entry>()
  private version=0
  private local:string
  private roots:Folder[]
  private uploads=new Map<string,{name:string,size:number,expires:number}>()
  private formats
  private names
  constructor(root:string,private shelf:Shelf,private audio=false){
    this.formats=audio?audioTypes:types
    this.names=audio?'audio_names':'movie_names'
    this.local=resolve(root,audio?'music':'movies')
    this.roots=audio?[]:shelf.read<Folder[]>('folders',[])
  }
  private title(name:string,label?:string){
    return ((label??basename(name,extname(name))).trim()||(this.audio?'未命名音频':'未命名影片')).slice(0,90)
  }
  folders(){return this.roots.map(f=>({id:f.id,name:basename(f.path)}))}
  async mount(path:string){
    const root=await directory(path)
    if(!this.roots.some(f=>f.path===root)){
      if(this.roots.length>=12)throw Error('请先移除暂时不用的目录')
      this.roots=this.shelf.save('folders',[...this.roots,{id:randomUUID(),path:root}])
    }
    await this.scan()
  }
  async unmount(id:string){
    this.roots=this.shelf.save('folders',this.roots.filter(f=>f.id!==id))
    this.entries.clear()
    await this.scan()
  }
  async scan(){
    const version=++this.version
    const next=new Map<string,Entry>(),formats=this.formats
    const labels=this.shelf.read<Record<string,string>>(this.names,{})
    let budget=6000
    const visit=async(root:string,dir:string,depth:number)=>{
      await directory(dir)
      for(const d of await readdir(dir,{withFileTypes:true})){
        if(--budget<0||next.size>=1000)return
        if(d.isSymbolicLink()||d.name.startsWith('.'))continue
        const path=join(dir,d.name)
        if(d.isDirectory()&&depth<5){await visit(root,path,depth+1).catch(()=>{});continue}
        if(!d.isFile()||!formats[ext(path)])continue
        const info=await check(root,path,formats).catch(()=>null)
        if(!info)continue
        const id=key(path+'|'+stamp(info))
        const title=this.title(d.name,labels[d.name])
        next.set(id,{path,root,stamp:stamp(info),film:{id,type:'local',title}})
      }
    }
    for(const root of [this.local,...this.roots.map(f=>f.path)])await visit(root,root,0).catch(()=>{})
    if(version===this.version)this.entries=next
    return this.list()
  }
  list(folder?:string){
    const root=folder?this.roots.find(f=>f.id===folder)?.path:undefined
    return [...this.entries.values()].filter(e=>!folder||e.root===root).map(e=>e.film)
  }
  get(id:string){return this.entries.get(id)?.film}
  prepare(name:string,size:number){
    if(name!==basename(name)||!this.formats[ext(name)]||!Number.isSafeInteger(size)||size<1||size>32*1024**3)throw invalid()
    for(const [id,item] of this.uploads)if(item.expires<Date.now())this.uploads.delete(id)
    if(this.uploads.size>=8)throw Error('请先完成当前导入')
    const id=randomUUID()
    this.uploads.set(id,{name,size,expires:Date.now()+60000})
    return id
  }
  async upload(id:string,req:IncomingMessage){
    const task=this.uploads.get(id)
    this.uploads.delete(id)
    if(!task||task.expires<Date.now()||Number(req.headers['content-length'])!==task.size)throw invalid()
    await mkdir(this.local,{recursive:true})
    await directory(this.local)
    const name=id+ext(task.name),target=join(this.local,name),tmp=target+'.part'
    let written=0
    const limit=new Transform({
      transform(chunk:Buffer,_encoding,done){
        written+=chunk.length
        if(written>task.size)return done(invalid())
        done(null,chunk)
      }
    })
    try{
      await pipeline(req,limit,createWriteStream(tmp,{flags:'wx',mode:0o600}))
      if((await lstat(tmp)).size!==task.size)throw invalid()
      await rename(tmp,target)
      const labels=this.shelf.read<Record<string,string>>(this.names,{})
      labels[name]=this.title(task.name)
      this.shelf.save(this.names,labels)
      await this.scan()
      return key(target+'|'+stamp(await check(this.local,target,this.formats)))
    }finally{await unlink(tmp).catch(()=>{})}
  }
  async stream(id:string,req:IncomingMessage,res:ServerResponse){
    const e=this.entries.get(id)
    if(!e||stamp(await check(e.root,e.path,this.formats))!==e.stamp)throw invalid()
    const file=await open(e.path,'r')
    try{
      const s=await file.stat({bigint:true})
      if(!s.isFile()||s.nlink!==1n||stamp(s)!==e.stamp||this.entries.get(id)?.stamp!==e.stamp||
         stamp(await check(e.root,e.path,this.formats))!==e.stamp)throw invalid()
      const size=Number(s.size),range=byteRange(req.headers.range,size)
      res.setHeader('Accept-Ranges','bytes')
      if(!range){res.writeHead(416,{'Content-Range':'bytes */'+size}).end();return}
      const {start,end}=range
      res.setHeader('Content-Type',this.formats[ext(e.path)])
      res.setHeader('Content-Length',end-start+1)
      if(req.headers.range)res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size)
      res.writeHead(req.headers.range?206:200)
      if(req.method==='HEAD'){res.end();return}
      await pipeline(file.createReadStream({start,end,autoClose:false}),res)
    }finally{await file.close()}
  }
}
