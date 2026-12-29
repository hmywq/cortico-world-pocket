import {createHash,randomUUID} from 'node:crypto'
import {lstat,mkdir,open,readFile,realpath,rename,unlink,writeFile} from 'node:fs/promises'
import {extname,isAbsolute,join,resolve} from 'node:path'
import {z} from 'zod'
import type {Notes} from './notes.ts'
import {category,moods,StickerPolicy} from './sticker-policy.ts'
import {ImportBatch,type Imported} from './sticker-import.ts'

const file=z.string().regex(/^sticker-[a-f0-9]{16}\.(?:png|jpe?g|webp|gif)$/i)
const batch=z.strictObject({files:z.array(file).min(1).max(100).refine(a=>new Set(a).size===a.length),rev:z.string().length(64)})
const field=z.string().trim().min(1).regex(/^[^\p{Cc}\p{Cf}[\]<>]+$/u)
const short=field.max(16)
const edit=batch.extend({patch:z.strictObject({emotion:short.optional(),tag:field.max(24).optional(),
  label:short.optional(),alias:short.optional()}).refine(p=>Object.keys(p).length>0&&!(p.alias&&p.label))})
const pick=z.strictObject({kind:z.literal('pick'),q:z.string().trim().max(40).optional(),emotion:short.optional()})
const confirm=z.strictObject({token:z.uuid(),confirm:z.literal(true)})
const clean=(v:unknown,n=40)=>typeof v==='string'?v.replace(/[\p{Cc}\p{Cf}[\]<>]/gu,'').trim().slice(0,n):''
const missing=(e:unknown)=>(e as NodeJS.ErrnoException)?.code==='ENOENT'
const changed=()=>Error('图库已变化，请重新打开后再操作')
const unsafe=()=>Error('图片不存在或不安全')
type Row=Record<string,unknown>&{file:string,hash:string}
type Entry={hash:string,file:string,label:string,alias:string,emotion:string,tag:string,summary:string,usage:string,stamp:string}
type Source={dir:string,index:Record<string,Row>,rev:string}
const hash=(data:string)=>createHash('sha256').update(data).digest('hex')
const bytesLimit=4*1024*1024
async function regular(path:string,limit=bytesLimit){
  const s=await lstat(path)
  if(!s.isFile()||s.nlink!==1||s.size<=0||s.size>limit||await realpath(path)!==path)throw unsafe()
  return s
}
function mime(b:Buffer){
  if(b.subarray(0,8).toString('hex')==='89504e470d0a1a0a')return 'png'
  if(/^GIF8[79]a/.test(b.toString('latin1',0,6)))return 'gif'
  if(b.toString('latin1',0,4)==='RIFF'&&b.toString('latin1',8,12)==='WEBP')return 'webp'
  if(b[0]===255&&b[1]===216&&b[2]===255)return 'jpeg'
}
async function image(path:string,full:boolean){
  const before=await regular(path)
  const fd=await open(path,'r')
  try{
    const s=await fd.stat()
    if(s.ino!==before.ino||s.dev!==before.dev||s.size!==before.size||s.nlink!==1)throw unsafe()
    const header=Buffer.alloc(12)
    await fd.read(header,0,12,0)
    const type=mime(header)
    if(!type||type!==extname(path).slice(1).toLowerCase().replace(/^jpg$/,'jpeg'))throw unsafe()
    const stamp=[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join('/')
    return {stamp,url:full?'data:image/'+type+';base64,'+(await fd.readFile()).toString('base64'):''}
  }finally{await fd.close()}
}
function indexed(key:string,r:Row){
  return file.safeParse(r?.file).success&&key===r.hash&&/^[a-f0-9]{16,64}$/i.test(key)&&r.file.slice(8,24)===key.slice(0,16)
}

export class Stickers {
  readonly policy:StickerPolicy
  private readonly data:string
  private readonly path:string
  private pending?:{token:string,until:number,rev:string,files:string[],stamps:string[]}
  private writing?:Promise<unknown>
  private batch=new ImportBatch()
  constructor(data:string,private bot:string,private db:Notes){
    this.policy=new StickerPolicy(db.shelf)
    this.data=resolve(data);this.path=join(this.data,'sticker-index.json')
  }
  private async directory(photo=false,create=false){
    let dir=photo?'images':'emoji'
    try{
      const cfg=JSON.parse(await readFile(join(this.bot,'config.json'),'utf8')).worlds?.qqbot
      dir=(photo?cfg?.imageDir?.trim():cfg?.sticker?.dir?.trim()||cfg?.emojiDir?.trim())||dir
    }catch(e){if(!missing(e))throw Error('请检查本地表情目录配置')}
    if(/^[\\/]{2}/.test(dir)||(!isAbsolute(dir)&&dir.split(/[\\/]/).includes('..')))throw unsafe()
    const path=resolve(this.data,dir)
    if(create&&path===join(this.data,'emoji')&&await realpath(this.data)===this.data){
      await mkdir(path).catch(e=>{if(e.code!=='EEXIST')throw e})
    }
    if(await realpath(path)!==path)throw unsafe()
    return path
  }
  private async source(photo=false):Promise<Source>{
    try{
      const path=photo?join(this.data,'image-index.json'):this.path
      await regular(path,8*1024*1024)
      const dir=await this.directory(photo)
      const raw=await readFile(path,'utf8')
      const index=JSON.parse(raw.replace(/^\uFEFF/,''))
      if(!index||typeof index!=='object'||Array.isArray(index))throw Error()
      if(!photo){
        const backup=this.db.shelf.read<Record<string,Row>>('sticker_imports',{})
        for(const [key,row] of Object.entries(backup))if(!Object.hasOwn(index,key)&&indexed(key,row))index[key]=row
      }
      return {dir,index,rev:hash(dir+'\0'+raw)}
    }catch(e){
      if(missing(e))return {dir:'',index:{},rev:''}
      throw Error('表情索引或目录不可用，请检查格式与权限')
    }
  }
  async tray(target?:string){
    if(!target)return []
    const {index}=await this.source()
    const files=new Set<string>()
    for(const [key,row] of Object.entries(index)){
      if(indexed(key,row)&&row.file!==target)files.add(row.file)
      if(files.size===11)break
    }
    return [...files]
  }
  async picture(arg:unknown,preview?:string){
    const a=z.strictObject({file:z.union([file,z.string().regex(/^image-[a-f0-9]{16}\.(?:png|jpe?g|webp|gif)$/i)])}).safeParse(arg)
    if(!a.success)throw unsafe()
    try{
      const name=a.data.file,photo=/^image-/i.test(name)
      if(photo&&name!==preview)throw unsafe()
      const src=await this.source(photo)
      const valid=Object.entries(src.index).some(([key,r])=>r?.file===name&&(photo?
        key===r.hash&&/^[a-f0-9]{64}$/i.test(key)&&name.slice(6,22)===key.slice(0,16):indexed(key,r)))
      if(!valid)throw unsafe()
      return (await image(join(src.dir,name),true)).url
    }catch{throw unsafe()}
  }
  private async read(){
    const src=await this.source()
    const edits=this.db.stickerEdits()
    const entries:Entry[]=[]
    const rows=Object.entries(src.index)
    // Bound simultaneous opens. Only the header is needed until a tile is visible.
    for(let i=0;i<rows.length;i+=12){
      const group=await Promise.all(rows.slice(i,i+12).map(async([key,row])=>{
        if(!indexed(key,row))return
        const info=await image(join(src.dir,row.file),false).catch(()=>undefined)
        if(!info)return
        for(const [field,{was,now}] of Object.entries(edits.get(key)??{})){
          if(clean(row[field])===was)row[field]=now
        }
        return {hash:key,file:row.file,stamp:info.stamp,emotion:clean(row.emotion)||'未知',
          tag:clean(row.tag),label:clean(row.label)||clean(row.alias),alias:clean(row.alias),summary:clean(row.summary,80),usage:clean(row.usage,80)}
      }))
      for(const row of group)if(row)entries.push(row)
    }
    return {src,entries,edits}
  }
  async list(){
    const {src,entries}=await this.read()
    return {rev:src.rev,moods,policy:this.policy.state(),items:entries.map(({hash,stamp,...item})=>({...item,category:category(item.emotion)}))}
  }
  import(arg:unknown){
    if(this.writing)return Promise.reject(changed())
    return this.writing=this.batch.run(arg,items=>this.add(items)).finally(()=>{this.writing=undefined})
  }
  private async add(items:Imported[]){
    const dir=await this.directory(false,true)
    const src=await this.source()
    const added:Record<string,Row>={}
    const created:string[]=[],tmp=this.path+'.'+randomUUID()+'.tmp'
    let committed=false
    try{
      const now=Date.now()
      for(const {bytes,...item} of items){
        if(Object.hasOwn(src.index,item.hash)||Object.hasOwn(added,item.hash))continue
        if(await realpath(dir)!==dir)throw unsafe()
        const path=join(dir,item.file)
        const fd=await open(path,'wx',0o600)
        created.push(path)
        try{await fd.writeFile(bytes);await fd.sync()}finally{await fd.close()}
        added[item.hash]={...item,tag:'',summary:'',usage:'',sources:[],count:1,firstSeen:now,lastSeen:now}
      }
      if(!created.length)return 0
      const raw=JSON.stringify({...src.index,...added})
      if(Buffer.byteLength(raw)>8*1024*1024)throw changed()
      await writeFile(tmp,raw,{flag:'wx',mode:0o600,flush:true})
      if((await this.source()).rev!==src.rev||await this.directory()!==dir)throw changed()
      if(!src.rev&&await lstat(this.path).then(()=>true,e=>{if(!missing(e))throw e;return false}))throw changed()
      await rename(tmp,this.path)
      committed=true
      this.db.shelf.save('sticker_imports',{...this.db.shelf.read('sticker_imports',{}),...added})
      return created.length
    }catch{
      throw Error(committed?'图库已写入，请重新打开检查索引':'导入失败，请检查目录与索引版本')
    }finally{
      if(!committed)for(const path of [...created,tmp])await unlink(path).catch(()=>{})
    }
  }
  async pick(arg:unknown){
    const parsed=pick.safeParse(arg)
    if(!parsed.success)throw Error('请用 emotion 或 q 挑表情')
    const q=parsed.data.q?.toLowerCase()??'',emotion=parsed.data.emotion
    const {items}=await this.list()
    const matches=items.filter(i=>(!emotion||emotion==='全部'||emotion===i.emotion||category(i.emotion)===emotion)&&
      [i.label,i.alias,i.emotion,i.tag,i.summary,i.usage].some(v=>v.toLowerCase().includes(q)))
    if(q)matches.sort((a,b)=>Number(b.label.toLowerCase()===q)-Number(a.label.toLowerCase()===q))
    const selected=matches.slice(0,6)
    return {files:selected.map(i=>i.file),items:selected.map(i=>(i.label||i.tag||i.summary||'表情').slice(0,12)+' · '+i.emotion.slice(0,8)+' [表情包:'+i.file+']')}
  }
  cancel(){this.pending=undefined}
  async prepare(arg:unknown){
    this.cancel()
    const parsed=batch.safeParse(arg)
    if(!parsed.success)throw changed()
    const {files,rev}=parsed.data
    const {src,entries}=await this.read()
    if(!rev||src.rev!==rev)throw changed()
    const stamps=files.map(name=>{
      const row=entries.find(i=>i.file===name)
      if(!row)throw changed()
      return row.stamp
    })
    const token=randomUUID()
    this.pending={token,until:Date.now()+90000,files,rev,stamps}
    return {token,count:files.length}
  }
  async close(){
    this.cancel();this.batch.cancel()
    await this.writing?.catch(()=>{}) // The original caller receives any failure.
  }
  change(arg:unknown,remove=false){
    if(this.writing)return Promise.reject(changed())
    return this.writing=this.persist(arg,remove).finally(()=>{this.writing=undefined})
  }
  private async persist(arg:unknown,remove:boolean){
    const staged=new Map<string,string>()
    const tmp=this.path+'.'+randomUUID()+'.tmp'
    let committed=false
    try{
      let files:string[],rev:string,stamps:string[]|undefined,patch:Record<string,string>|undefined
      if(remove){
        const check=confirm.safeParse(arg),p=this.pending
        if(!check.success||!p||p.token!==check.data.token||p.until<=Date.now())throw Error('请重新确认删除')
        this.cancel()
        ;({files,rev,stamps}=p)
      }else{
        const parsed=edit.safeParse(arg)
        if(!parsed.success)throw Error('请检查选中项、情绪、标签和别名')
        ;({files,rev}=parsed.data)
        const {alias,...fields}=parsed.data.patch
        patch=alias?{...fields,label:alias}:fields
      }
      const {src,entries,edits}=await this.read()
      if(!rev||rev!==src.rev)throw changed()
      const records=files.map((name,i)=>{
        const item=entries.find(e=>e.file===name)
        if(!item||stamps&&stamps[i]!==item.stamp)throw changed()
        return item
      })
      for(const [i,item] of records.entries()){
        const row=src.index[item.hash]
        if(!patch){delete src.index[item.hash];edits.delete(item.hash);continue}
        const fields=edits.get(item.hash)??{}
        for(const [key,value] of Object.entries(patch)){
          const now=key==='label'&&files.length>1?value+(i+1):value
          const current=clean(row[key]),prev=fields[key]
          fields[key]={was:prev?.now===current?prev.was:current,now}
          row[key]=now
        }
        edits.set(item.hash,fields)
      }
      const raw=JSON.stringify(src.index)
      await writeFile(tmp,raw,{flag:'wx',mode:0o600,flush:true})
      for(const item of records){
        const path=join(src.dir,item.file)
        if((await image(path,false)).stamp!==item.stamp)throw changed()
        if(remove){
          const moved=path+'.'+randomUUID()+'.tmp'
          await rename(path,moved);staged.set(moved,path)
        }
      }
      if((await this.source()).rev!==rev)throw changed()
      await rename(tmp,this.path)
      committed=true
      this.db.saveStickerEdits(records.map(item=>item.hash),edits)
      if(remove){
        const backup=this.db.shelf.read<Record<string,Row>>('sticker_imports',{})
        for(const item of records)delete backup[item.hash]
        this.db.shelf.save('sticker_imports',backup)
      }
      for(const moved of staged.keys())await unlink(moved)
      return {changed:records.length,rev:hash(src.dir+'\0'+raw)}
    }catch(e){
      if(committed)throw Error('索引已保存，请核对本机标注与临时图片')
      for(const [moved,path] of staged)await rename(moved,path)
      if((e as NodeJS.ErrnoException)?.code)throw Error('未保存，请检查文件权限后重新打开')
      throw e
    }finally{
      if(!committed)await unlink(tmp).catch(()=>{})
    }
  }
}
