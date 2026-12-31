import {it,expect,afterEach} from 'vitest'
import {join} from 'node:path'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,mkdirSync,readdirSync,existsSync,linkSync,renameSync,symlinkSync} from 'node:fs'
import type {WorldHost} from 'cortico/core/types.ts'
import {PocketWorld} from '../src/index.ts'
import {estimateTokens} from '../src/surf/snapshots.ts'
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRfsAAAAASUVORK5CYII=','base64')
const rows=Array.from({length:6},(_,i)=>{
 const hash=String(i+1).repeat(64)
 return {hash,file:'sticker-'+hash.slice(0,16)+'.png',ext:'.png',emotion:i===5?'未知':'开心',label:'月饼'+i,
   tag:'中秋',usage:'一起吃饭',summary:'星星',sources:['private:123456'],count:6,firstSeen:9,lastSeen:11,future:{v:[1,2]}}
})
const files=rows.map(x=>x.file)
const original=Object.fromEntries(rows.map(x=>[x.hash,x]))
let root:string,w:PocketWorld
async function setup(dir='emoji',empty=false){
 root=mkdtempSync('.sandbox-stickers-')
 const media=join(root,dir),index=join(root,'sticker-index.json')
 if(!empty){
   mkdirSync(media,{recursive:true})
   for(const name of files)writeFileSync(join(media,name),png)
   writeFileSync(index,JSON.stringify(original))
   if(dir!=='emoji')writeFileSync(join(root,'config.json'),JSON.stringify({worlds:{qqbot:{sticker:{dir}}}}))
 }
 w=new PocketWorld({botDir:root,dataDir:root,cfg:{enabled:true,consoleUrl:''}})
 await w.start({} as WorldHost)
 await w.panel('rhythm',{value:{start:0,end:0}})
 const panel=(method:string,arg={})=>w.panel(method,arg) as Promise<any>
 const list=()=>panel('stickers')
 const disk=()=>JSON.parse(readFileSync(index,'utf8'))
 const call=async(op:string,args?:object)=>{
   const {text}=await w.tools()[0].handler({op,app:'stickers',args},{} as never) as {text:string}
   expect(estimateTokens(text)).toBeLessThanOrEqual(200)
   return JSON.parse(text)
 }
 return {media,index,panel,list,disk,call}
}
afterEach(async()=>{await w.stop();rmSync(root,{recursive:true})})
it('独立空态，不创建索引或图库',async()=>{
 const {media,index,list,call}=await setup('emoji',true)
 expect((await list()).items).toEqual([])
 expect((await call('pick')).items).toEqual([])
 expect(existsSync(media)||existsSync(index)).toBe(false)
})
it('演出抽屉只取索引内最多十一张陪选图，忽略坏行与未登记图片，目标不重复',async()=>{
 const {panel,media,index}=await setup()
 const extras=Array.from({length:10},(_,i)=>{
   const hash='c'+String(i).repeat(63)
   return {hash,file:'sticker-'+hash.slice(0,16)+'.png'}
 })
 for(const item of extras)writeFileSync(join(media,item.file),png)
 const contents=JSON.stringify({bad:{file:'../bad.png'},...original,...Object.fromEntries(extras.slice(0,-1).map(i=>[i.hash,i]))})
 writeFileSync(index,contents)
 expect(await panel('qq-tray')).toEqual([])
 w.outputTap().onEvent({type:'response.output_item.done',item:{type:'function_call',status:'completed',name:'qq_send',
   arguments:JSON.stringify({to:'group:1',text:'[表情包:'+files[0]+']'})}} as never)
 w.onRunPhase({state:'tools',enteredAt:'now',running:['qq_send']})
 await new Promise<void>(resolve=>setImmediate(resolve))
 const names=await panel('qq-tray')
 expect(names).toEqual([...files.slice(1),...extras.slice(0,6).map(i=>i.file)])
 expect(readFileSync(index,'utf8')).toBe(contents)
 await panel('qq-dismiss')
 expect(await panel('qq-tray')).toEqual([])
})
it('只读展示 QQ 正在演出的索引图片，拒绝越界、串图、错配和结束后取图',async()=>{
 const {panel}=await setup()
 const dir=join(root,'images'),index=join(root,'image-index.json')
 mkdirSync(dir)
 const hash='a'.repeat(64),file='image-'+hash.slice(0,16)+'.png'
 const other=file.replace(/a{16}/,'b'.repeat(16))
 for(const name of [file,other])writeFileSync(join(dir,name),png)
 const lookup=(name:string)=>panel('sticker-picture',{file:name})
 const src=JSON.stringify({[hash]:{hash,file}})
 writeFileSync(index,src)
 await expect(lookup(file)).rejects.toThrow()
 w.outputTap().onEvent({type:'response.output_item.done',item:{type:'function_call',status:'completed',name:'qq_send',
   arguments:JSON.stringify({to:'group:1',text:'[图片:'+file+']'})}} as never)
 w.onRunPhase({state:'tools',enteredAt:'now',running:['qq_send']})
 await new Promise<void>(resolve=>setImmediate(resolve))
 expect(await lookup(file)).toBe('data:image/png;base64,'+png.toString('base64'))
 await expect(lookup('../'+file)).rejects.toThrow()
 await expect(lookup(other)).rejects.toThrow()
 expect(readFileSync(index,'utf8')).toEqual(src)
 writeFileSync(index,JSON.stringify({[hash]:{hash:'b'.repeat(64),file}}))
 await expect(lookup(file)).rejects.toThrow()
 writeFileSync(index,src)
 await panel('qq-dismiss')
 await expect(lookup(file)).rejects.toThrow()
})
it('按版本原子批改，兼容自定义目录和未知字段，旧插件回写后仍能按别名找图',async()=>{
 const {panel,index,list,disk}=await setup('my-emoji')
 const {items,rev}=await list()
 expect(items).toHaveLength(6)
 expect(JSON.stringify(items)).not.toContain('private:')
 expect(await panel('sticker-picture',{file:files[0]})).toBe('data:image/png;base64,'+png.toString('base64'))
 const edit={rev,files:files.slice(0,2),patch:{emotion:'可爱',label:'抱抱',tag:'拥抱'}}
 expect(await panel('sticker-edit',edit)).toMatchObject({changed:2})
 for(const [i,{hash}] of rows.entries())expect(disk()[hash]).toEqual(i<2?{...rows[i],...edit.patch,label:'抱抱'+(i+1)}:rows[i])
 await expect(panel('sticker-edit',edit)).rejects.toThrow()
 expect(readdirSync(root).filter(n=>n.includes('sticker-index'))).toEqual(['sticker-index.json'])
 writeFileSync(index,JSON.stringify(original))
 await w.stop();await w.start({} as WorldHost)
 expect((await list()).items[0].label).toBe('抱抱1')
 const newer=disk();newer[rows[0].hash].label='另一端新标注'
 writeFileSync(index,JSON.stringify(newer))
 expect((await list()).items[0].label).toBe('另一端新标注')
})
it('批量快标回传新版本，可继续单张快标，保留标签和别名',async()=>{
 const {panel,list,disk}=await setup()
 const edit=(rev:string,files:string[],emotion:string)=>panel('sticker-edit',{rev,files,patch:{emotion}})
 const first=await edit((await list()).rev,files.slice(0,2),'未知')
 expect(first.rev).toBe((await list()).rev)
 const next=await edit(first.rev,files.slice(0,2),'得意')
 await edit(next.rev,[files[5]],'吃瓜')
 expect((await list()).items.some((r:any)=>r.emotion==='未知')).toBe(false)
 expect(disk()[rows[5].hash]).toEqual({...rows[5],emotion:'吃瓜'})
})
it('关机等待已确认的修改完成后再释放数据库',async()=>{
 const {list,panel,disk}=await setup()
 const save=panel('sticker-edit',{rev:(await list()).rev,files,patch:{tag:'晚安'}})
 await Promise.all([w.stop(),save])
 expect(Object.values(disk()).every(item=>(item as {tag:string}).tag==='晚安')).toBe(true)
})
it('删除需二次确认，绑定选中项和版本，拒绝换图、冲突、重放',async()=>{
 const {panel,media,index,list,disk}=await setup()
 const prepare=async()=>panel('sticker-prepare',{files:files.slice(0,2),rev:(await list()).rev})
 const a=await prepare()
 await expect(panel('sticker-delete',{token:a.token,confirm:false})).rejects.toThrow()
 await expect(panel('sticker-delete',{token:a.token,files,confirm:true})).rejects.toThrow()
 expect(disk()).toEqual(original)
 writeFileSync(index,JSON.stringify(original,null,2))
 await expect(panel('sticker-delete',{token:a.token,confirm:true})).rejects.toThrow()
 const b=await prepare()
 writeFileSync(join(media,files[0]),Buffer.concat([png,png]))
 await expect(panel('sticker-delete',{token:b.token,confirm:true})).rejects.toThrow()
 expect(readdirSync(media)).toHaveLength(6)
 const valid={token:(await prepare()).token,confirm:true}
 expect(await panel('sticker-delete',valid)).toMatchObject({changed:2})
 expect(readdirSync(media).sort()).toEqual(files.slice(2))
 expect(Object.keys(disk())).toHaveLength(4)
 await expect(panel('sticker-delete',valid)).rejects.toThrow()
})
it('媒体与修改只认索引内普通图片，拒绝穿越、链接、伪造文件、坏索引及越权操作',async()=>{
 const {media,panel,list,index,disk,call}=await setup()
 const picture=(file:string)=>panel('sticker-picture',{file})
 for(const name of ['../'+files[0],'..\\'+files[0],'%2e%2e/'+files[0],files[0]+':data','sticker-eeeeeeeeeeeeeeee.png'])await expect(picture(name)).rejects.toThrow()
 const path=join(media,files[0])
 writeFileSync(path,'<svg/>')
 await expect(picture(files[0])).rejects.toThrow()
 rmSync(path);linkSync(join(media,files[1]),path)
 await expect(picture(files[0])).rejects.toThrow()
 const data=disk();data[rows[2].hash].file='../'+files[2]
 writeFileSync(index,JSON.stringify(data))
 const {items,rev}=await list()
 expect(items.map((i:{file:string})=>i.file)).not.toContain(files[2])
 await expect(panel('sticker-edit',{rev,files:[files[2]],patch:{label:'不行'}})).rejects.toThrow()
 expect((await call('sticker-delete',{confirm:true})).ok).toBe(false)
 const moved=join(root,'external')
 renameSync(media,moved);symlinkSync(join(process.cwd(),moved),media,'junction')
 await expect(picture(files[4])).rejects.toThrow()
 writeFileSync(index,'{')
 await expect(list()).rejects.toThrow()
 expect(readFileSync(index,'utf8')).toBe('{')
})
it('pocket_use 发现挑图，情绪、关键词与别名精确检索，只给真实文件短回执并高亮',async()=>{
 const {panel,call,list}=await setup()
 const events:Record<string,unknown>[]=[]
 w.subscribe(e=>events.push(e))
 expect((await call('open')).actions.pick).toContain('emotion')
 const picks=await call('pick',{emotion:'开心',q:'中秋'})
 expect(picks.items).toHaveLength(5)
 expect(picks.items[0]).toContain('[表情包:'+files[0]+']')
 expect(JSON.stringify(picks)).not.toMatch(/sources|private:|usage|星星/)
 expect(events).toContainEqual(expect.objectContaining({app:'stickers',action:'pick',files:files.slice(0,5)}))
 await panel('sticker-edit',{rev:(await list()).rev,files:[files[5]],patch:{alias:'啃月亮'}})
 expect((await call('pick',{q:'啃月亮'})).items).toEqual(['啃月亮 · 未知 [表情包:'+files[5]+']'])
 expect((await call('pick',{q:'火锅'})).items).toEqual([])
 expect((await call('pick',{file:'../../bad'})).ok).toBe(false)
})

it('单张表情 4 MiB 上限，超一字节不读入',async()=>{
 const {panel,media}=await setup()
 const target=join(media,files[0])
 const size=4*1024*1024
 const payload=Buffer.concat([png,Buffer.alloc(size-png.length)])
 writeFileSync(target,payload)
 expect((await panel('sticker-picture',{file:files[0]})).length).toBeGreaterThan(size)
 writeFileSync(target,Buffer.concat([payload,Buffer.alloc(1)]))
 await expect(panel('sticker-picture',{file:files[0]})).rejects.toThrow()
})
