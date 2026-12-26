import {test,expect,vi} from 'vitest'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import type {WorldHost} from 'cortico/core/types.ts'
import {PocketWorld} from '../src/index.ts'

test('播放只接受 BV 和分 P，关闭时收回手机，信号文件不含网址、正文或原包写入',async()=>{
 const dir=mkdtempSync('.sandbox-video-')
 const dataDir=join(dir,'data'), root=join(dataDir,'figures')
 for(const id of ['gemini-pet','gemini-pet-pocket']){
  mkdirSync(join(root,id),{recursive:true})
  writeFileSync(join(root,id,'pocket-state.json'),'{}')
 }
 const player={open:vi.fn(),close:vi.fn(),control:vi.fn(),state:()=>null}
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
   expect(Object.keys(signal()).sort()).toEqual(['app','id','until'])
   expect(readFileSync(join(root,'gemini-pet','pocket-state.json'),'utf8')).toBe('{}')
   await w.execute('act',{op:'close'})
   expect(player.close).toHaveBeenCalled()
   expect(signal().until).toBe(0)
 }finally{await w.stop();rmSync(dir,{recursive:true})}
})
