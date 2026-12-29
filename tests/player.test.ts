import {test,expect,vi} from 'vitest'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import type {WorldHost} from 'cortico/core/types.ts'
import {Reader} from '../src/reader.ts'
import {PocketWorld} from '../src/index.ts'

test('普通播放不取画面，watch 单次送帧，模型文字回执不含字节且清空缓冲区',async()=>{
 const dir=mkdtempSync('.sandbox-watch-'),jpeg=Buffer.alloc(256,13)
 const reader=new Reader()
 vi.spyOn(reader,'read').mockResolvedValue({title:'星河'} as never)
 vi.spyOn(reader,'nearby').mockResolvedValue('途经天琴座')
 const frame=vi.fn(async()=>({source:'video' as const,jpeg,seconds:48.26}))
 const state={bvid:'BV1B7411m7LV',page:1,media:{seconds:48,paused:false,title:'星河',duration:180}}
 const player={frame,open:vi.fn(),control:vi.fn(),close:vi.fn(),state:()=>state as never}
 const inspect=vi.fn(async()=>({model:'fixture',attempts:1,description:'紫色星星',elapsedMs:50}))
 const w=new PocketWorld({botDir:dir,dataDir:dir,cfg:{enabled:true,consoleUrl:''}},reader,()=>player,inspect)
 try{
   await w.start({} as WorldHost)
   await w.execute('read',{kind:'state'})
   expect((await w.execute('read',{kind:'watch',url:'https://example.org'})).failed).toBe(true)
   expect(frame).not.toHaveBeenCalled()
   const got=await w.tools()[0].handler({op:'watch'},{role:'test'} as never)
   expect(got).not.toHaveProperty('blobs')
   expect(JSON.parse((got as {text:string}).text)).toMatchObject({description:'紫色星星',captions:'途经天琴座',currentTime:48.26})
   expect(frame).toHaveBeenCalledOnce()
   expect(inspect).toHaveBeenCalledOnce()
   expect(jpeg.some(Boolean)).toBe(false)
 }finally{await w.stop();rmSync(dir,{recursive:true})}
})

test('播放只接受 BV 和分 P，关闭时收回手机，信号文件不含网址、正文或原包写入',async()=>{
 const dir=mkdtempSync('.sandbox-video-')
 const dataDir=join(dir,'data'), root=join(dataDir,'figures')
 for(const id of ['gemini-pet','gemini-pet-pocket']){
  mkdirSync(join(root,id),{recursive:true})
  writeFileSync(join(root,id,'pocket-state.json'),'{}')
 }
 const player={frame:vi.fn(),open:vi.fn(),close:vi.fn(),control:vi.fn(),state:()=>null}
 const w=new PocketWorld({botDir:dir,dataDir,cfg:{enabled:true,consoleUrl:''}},undefined,()=>player)
 try{
   await w.start({} as WorldHost)
   for(const args of [{bvid:'../player'},{url:'https://evil.com/video/BV1B7411m7LV'},{bvid:'BV1B7411m7LV',page:0},{bvid:'BV1B7411m7LV',capture:true}]){
    expect((await w.execute('act',{op:'play',...args})).failed).toBe(true)
   }
   expect(player.open).not.toHaveBeenCalled()
   const reply=await w.execute('act',{op:'play',bvid:'BV1B7411m7LV',page:2})
   expect(reply.failed).toBe(false)
   expect(player.open).toHaveBeenCalledWith('BV1B7411m7LV',2)
   expect(reply.tokens).toBeLessThan(200)
   expect(w.phone.state()).toMatchObject({app:'video',owned:true})
   const signal=()=>JSON.parse(readFileSync(join(root,'gemini-pet-pocket','pocket-state.json'),'utf8'))
   expect(signal().app).toBe('video')
   const id=signal().id
   await vi.waitFor(()=>expect(w.phone.state().held).toBe(true))
   w.onRunPhase({state:'tools',enteredAt:'now',running:['pet_move_to','pet_say']})
   w.onRunPhase({state:'tools',enteredAt:'now',running:[]})
   expect(signal()).toMatchObject({app:'video',id})
   expect(player.close).not.toHaveBeenCalled()
   expect(Object.keys(signal()).sort()).toEqual(['app','id','until'])
   expect(readFileSync(join(root,'gemini-pet','pocket-state.json'),'utf8')).toBe('{}')
   await w.execute('act',{op:'close'})
   expect(player.close).toHaveBeenCalled()
   expect(signal().until).toBe(0)
 }finally{await w.stop();rmSync(dir,{recursive:true})}
})
test('capture 只取播放中的本地画面，清零原帧，不调用识图或回传附件',async()=>{
 const dir=mkdtempSync('.sandbox-snap-')
 const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJVAA//Z','base64')
 const frame=vi.fn(async()=>({source:'video' as const,jpeg,seconds:1}))
 const inspect=vi.fn()
 const w=new PocketWorld({dataDir:dir,botDir:dir,cfg:{enabled:true,consoleUrl:''}},new Reader(),()=>({
   frame,open:vi.fn(),control:vi.fn(),close:vi.fn(),state:()=>({bvid:'BV1234567890',page:1,media:{seconds:1}} as never)
 }),inspect)
 try{
   await w.start({} as WorldHost)
   const call=(args:object)=>w.tools()[0].handler({op:'capture',app:'browser',args},{} as never)
   expect(await call({path:'../x'})).toHaveProperty('failed',true)
   await w.panel('rhythm',{value:{quiet:true}})
   expect(await call({})).toHaveProperty('failed',true)
   expect(frame).not.toHaveBeenCalled()
   await w.panel('rhythm',{value:{quiet:false}})
   const reply=await call({})
   expect(reply).not.toHaveProperty('blobs')
   expect(JSON.parse((reply as {text:string}).text)).toMatchObject({ok:true,album:true})
   expect(jpeg.some(Boolean)).toBe(false)
   expect(frame).toHaveBeenCalledOnce()
   expect(inspect).not.toHaveBeenCalled()
   expect(await w.panel('album')).toMatchObject({total:1,items:[{source:'视频抓拍'}]})
 }finally{await w.stop();rmSync(dir,{recursive:true})}
})
