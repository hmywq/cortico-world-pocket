import {expect,it,onTestFinished} from 'vitest'
import {mkdirSync,mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import type {IncomingMessage} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {Readable} from 'node:stream'
import {Library} from '../src/library.ts'
import {Shelf} from '../src/shelf.ts'

function setup(audio=false){
 const root=mkdtempSync(join(tmpdir(),'pocket-library-'))
 const db=new DatabaseSync(':memory:')
 onTestFinished(()=>{db.close();rmSync(root,{recursive:true,force:true})})
 return {lib:new Library(root,new Shelf(db),audio),dir:join(root,audio?'music':'movies')}
}
function request(size:number,chunks:Iterable<Buffer>){
 return Object.assign(Readable.from(chunks),{headers:{'content-length':String(size)}}) as IncomingMessage
}

it.each([
 {audio:true,ext:'.mp3',title:'未命名音频'},
 {audio:false,ext:'.mp4',title:'未命名影片'}
])('扫描和导入 $ext 均修剪标题，空白标题回退为 $title',async({audio,ext,title})=>{
 const {lib,dir}=setup(audio)
 mkdirSync(dir)
 writeFileSync(join(dir,'   '+ext),'a')
 writeFileSync(join(dir,'  远方  '+ext),'b')
 expect((await lib.scan()).map(item=>item.title).sort()).toEqual([title,'远方'].sort())
 for(const [name,expected] of [['   ',title],['  海风  ','海风']]){
   const id=await lib.upload(lib.prepare(name+ext,2),request(2,[Buffer.from('1'),Buffer.from('2')]))
   expect(lib.get(id)?.title).toBe(expected)
 }
})

it('声明两字节，第二块超量即中止，不等剩余数据流完，清掉临时文件',async()=>{
 const {lib,dir}=setup()
 let drained=false
 function* chunks(){
   yield Buffer.from('1')
   yield Buffer.from('23')
   for(let i=0;i<16;i++)yield Buffer.alloc(1024)
   drained=true
 }
 const req=request(2,chunks())
 await expect(lib.upload(lib.prepare('海.mp4',2),req)).rejects.toThrow('只能读取')
 expect(drained).toBe(false)
 expect(req.destroyed).toBe(true)
 expect(readdirSync(dir)).toEqual([])
})

it('上传不足声明大小也不入库，不留下半成品',async()=>{
 const {lib,dir}=setup(true)
 await expect(lib.upload(lib.prepare('海.mp3',2),request(2,[Buffer.from('1')]))).rejects.toThrow('只能读取')
 expect(readdirSync(dir)).toEqual([])
})
