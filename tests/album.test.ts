import {expect,it,onTestFinished,vi} from 'vitest'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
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
