import {expect,it,onTestFinished,vi} from 'vitest'
import {linkSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {open} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Album} from '../src/album.ts'

vi.mock('node:fs/promises',async original=>{
 const fs=await original<typeof import('node:fs/promises')>()
 return {...fs,open:vi.fn(fs.open)}
})
const png=readFileSync('assets/album.png')
function gallery(){
 const root=mkdtempSync(join(tmpdir(),'pocket-album-'))
 onTestFinished(()=>rmSync(root,{recursive:true,force:true}))
 function add(dir:string){
   mkdirSync(join(root,dir),{recursive:true})
   const path=join(root,dir,'海岸.png')
   writeFileSync(path,png)
   return path
 }
 return {root,add}
}

async function photoFile(){
 const {root,add}=gallery()
 const path=add('images'),album=new Album(root,'images')
 const {items}=await album.list({})
 const file=await open(path,'r')
 vi.mocked(open).mockResolvedValueOnce(file)
 return {file,photo:()=>album.photo(items[0].id)}
}

it('单次读取只能取得部分字节时仍返回完整原图',async()=>{
 const {file,photo}=await photoFile()
 vi.spyOn(file,'read').mockResolvedValueOnce({bytesRead:32,buffer:png.subarray(0,32)})
 const {image}=await photo()
 expect(image==='data:image/png;base64,'+png.toString('base64')).toBe(true)
})

it('读出长度与文件信息不符时，即使内容是有效 PNG 也拒绝返回',async()=>{
 const {file,photo}=await photoFile()
 vi.spyOn(file,'readFile').mockResolvedValueOnce(readFileSync('assets/home.png'))
 await expect(photo().then(p=>p.image.length)).rejects.toThrow('普通图片')
})

it('外部图库支持正斜杠、Windows 反斜杠和四级混合路径，保持只读',async()=>{
 const {root,add}=gallery()
 add('imggen/images')
 add('imggen/images/画集/冬')
 for(const dir of ['imggen\\images','imggen/images','imggen\\images/画集\\冬']){
   const album=new Album(root,dir)
   const {items}=await album.list({})
   expect(items,dir).toEqual([{id:expect.any(String),source:'生图',at:expect.any(Number)}])
   await expect(album.prepare(items[0].id)).rejects.toThrow('外部图库只读')
 }
})

it('空路径段、绝对路径、上级目录、内部目录和五级图库均不可用',async()=>{
 const {root,add}=gallery()
 add('imggen/images')
 add('Pocket/images')
 add('imggen/images/a/b/c')
 for(const dir of ['','imggen//images','imggen\\\\images','imggen/images/','/imggen/images','//imggen/images',
   '\\\\imggen\\images','C:'+'\\imggen\\images','imggen\\..\\imggen/images','Pocket\\images','imggen/images/a/b/c']){
   expect(await new Album(root,dir).list({}),dir).toEqual({items:[],total:0})
 }
})

it('生图库跨日期同名不串图，顶层与一层按页读取，重开仍只读',async()=>{
 const {root,add}=gallery()
 add('imggen')
 for(let day=11;day<=23;day++)add('imggen/2026-11-'+day)
 add('imggen/草图/二层')
 const album=new Album(root,'imggen')
 const first=await album.list({}),last=await album.list({offset:12})
 expect(first.total).toBe(14)
 expect(first.items).toHaveLength(12)
 expect(last.items).toHaveLength(2)
 const all=[...first.items,...last.items]
 expect(new Set(all.map(p=>p.id)).size).toBe(14)
 expect(JSON.stringify(all)).not.toMatch(/imggen|2026-|海岸/)
 const reopened=new Album(root,'imggen')
 for(const item of all){
   expect(item.source).toBe('生图')
   expect((await reopened.photo(item.id)).image==='data:image/png;base64,'+png.toString('base64')).toBe(true)
   await expect(reopened.prepare(item.id)).rejects.toThrow('只读')
 }
})

it('拒绝隐藏、不安全、跨界目录，硬链、假图、非图片和超限文件均不入册',async()=>{
 const {root,add}=gallery()
 const dir=join(root,'imggen','2026-11-29')
 add('imggen/2026-11-29')
 for(const name of ['.trash','bad.dir','含 空格','a'.repeat(73),'2026-11-29/deeper'])add('imggen/'+name)
 const source=add('outside')
 symlinkSync(join(root,'outside'),join(root,'imggen','2026-11-30'),'junction')
 linkSync(source,join(dir,'copy.png'))
 writeFileSync(join(dir,'imggen-secret.json'),png)
 writeFileSync(join(dir,'fake.png'),Buffer.alloc(100,65))
 writeFileSync(join(dir,'large.png'),Buffer.alloc(4*1024*1024+1))
 const album=new Album(root,'imggen')
 const list=await album.list({})
 expect(list.total).toBe(1)
 const id=list.items[0].id
 expect((await album.photo(id)).source).toBe('生图')
 renameSync(dir,join(root,'saved'))
 symlinkSync(join(root,'saved'),dir,'junction')
 await expect(album.photo(id)).rejects.toThrow()
 expect((await album.list({})).total).toBe(0)
})

it('本机相册不扩展目录层级，日期子目录里的文件不会获得删除权限',async()=>{
 const {root,add}=gallery()
 const path=add('pocket/album/2026-11-11')
 renameSync(path,join(root,'pocket/album/2026-11-11','snap-'+crypto.randomUUID()+'.png'))
 expect(await new Album(root).list({})).toEqual({total:0,items:[]})
})
