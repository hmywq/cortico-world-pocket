import {ecology,safeTitle} from '../src/footprint.ts'
import {it,expect} from 'vitest'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,symlinkSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import type {WorldHost} from 'cortico/core/types.ts'
import {PocketWorld} from '../src/index.ts'

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
async function setup(hidePrivate=false){
 const dir=mkdtempSync('.sandbox-life-')
 const world=new PocketWorld({dataDir:dir,botDir:dir,cfg:{enabled:true,consoleUrl:'',hidePrivate,galleryDir:'imggen'}})
 const start=()=>world.start({} as WorldHost)
 await start()
 return {world,dir,start,stop:async()=>{await world.stop();rmSync(dir,{recursive:true,force:true})}}
}
it('壁纸按内容验证，持久化不占便签版本，不收任意路径',async()=>{
 const {world:w,start,stop}=await setup()
 try{
   for(const bad of [{wall:'../../tmp'},{file:'../a.png'},{image:png.replace('png','jpeg')},{image:'data:image/png;base64,iVBORw0KGgo='},{image:png+'A'.repeat(5600000)}])
     await expect(w.panel('theme',bad)).rejects.toThrow()
   await w.panel('theme',{mode:'dark',image:png})
   await w.stop();await start()
   expect(await w.panel('theme')).toEqual({mode:'dark',wall:'custom',image:png})
   await w.panel('theme',{wall:'dust'})
   expect(await w.panel('theme')).toEqual({mode:'dark',wall:'dust'})
   expect(await w.panel('state')).toMatchObject({rev:0})
 }finally{await stop()}
})

it('外部图只读，便签保留关联，确认码单次有效，目录链接被拒绝',async()=>{
 const {world:w,dir,stop}=await setup()
 try{
   expect(await w.panel('album')).toEqual({items:[],total:0})
   const ext=join(process.cwd(),dir,'imggen')
   mkdirSync(ext)
   writeFileSync(join(ext,'海岸.png'),Buffer.from(png.split(',')[1],'base64'))
   const {items}=await w.panel('album') as {items:{id:string,source:string}[]}
   expect(items[0].source).toBe('生图')
   await expect(w.panel('photo-prepare',items[0])).rejects.toThrow('只读')
   await expect(w.panel('photo',{id:'../海岸.png'})).rejects.toThrow()
   const {id}=await w.panel('photo-import',{image:png}) as {id:string}
   await w.panel('photo-note',{id,caption:'海风',requestId:crypto.randomUUID()})
   expect(await w.panel('notes')).toMatchObject({items:[{photo:id,text:expect.stringContaining('海风')}]})
   const ticket=await w.panel('photo-prepare',{id}) as {token:string}
   await expect(w.panel('photo-delete',{token:ticket.token})).rejects.toThrow()
   await expect(w.panel('photo-delete',{token:ticket.token,confirm:true})).rejects.toThrow()
   const {token}=await w.panel('photo-prepare',{id}) as {token:string}
   await w.panel('photo-delete',{token,confirm:true})
   await expect(w.panel('photo-delete',{token,confirm:true})).rejects.toThrow()
   expect(existsSync(join(ext,'海岸.png'))).toBe(true)
   const local=join(dir,'pocket','album')
   rmSync(local,{recursive:true})
   symlinkSync(ext,local,'junction')
   await expect(w.panel('photo-import',{image:png})).rejects.toThrow()
 }finally{await stop()}
})
it('卸载相册或便签后，旧照片不能写入便签，版本保持不变',async()=>{
 const {world:w,stop}=await setup()
 try{
   const {id}=await w.panel('photo-import',{image:png}) as {id:string}
   for(const app of ['album','notes']){
     await w.panel('catalog',{op:'install',id:app,on:false})
     const save=w.panel('photo-note',{id,caption:'海风',requestId:crypto.randomUUID()})
     await expect(save,app).rejects.toThrow('请先安装相册和便签')
     await w.panel('catalog',{op:'install',id:app,on:true})
   }
   expect(await w.panel('notes')).toMatchObject({rev:0,items:[]})
 }finally{await stop()}
})
it('旁路只留活动类型，录屏隐藏私聊，无模型回执或切页',async()=>{
 const {world:w,stop}=await setup(true)
 const events:unknown[]=[]
 try{
   await w.panel('preview-app',{app:'notes'})
   w.subscribe(e=>events.push(e))
   const run=(running:string[])=>w.onRunPhase({state:'tools',running,enteredAt:'now'})
   for(const action of ['private','group_send','bottle','moment','square','werewolf']){
     w.outputTap().onEvent({type:'response.output_item.done',item:{type:'function_call',name:'starpost_use',status:'completed',arguments:JSON.stringify({op:action,text:'私密 12345678 https://example.org'})}} as never)
     run(['starpost_use']);run([])
   }
   run(['feast_eat','qq_send']);run([])
   await new Promise(resolve=>setImmediate(resolve))
   const data=await w.panel('footprint')
   for(const s of ['群聊','漂流瓶','动态','广场','狼人杀','用餐'])expect(JSON.stringify(data)).toContain(s)
   expect(JSON.stringify([events,data])).not.toMatch(/私聊|私密|12345678|example.org|receipt/)
   expect(w.phone.state().app).toBe('notes')
   expect(await w.panel('footprint',{offset:1})).toMatchObject({items:[]})
 }finally{await stop()}
})
it('星邮原生 family 和 argsJson 只解析路由，生活日程与餐桌分开',()=>{
 const route=(family:string,target='',hide=false)=>ecology('starpost_use',JSON.stringify({family,action:'read',argsJson:JSON.stringify({target,text:'私聊 漂流瓶'})}),hide)
 for(const [f,k] of [['post','moment'],['group','group'],['square','square'],['bottle','bottle'],['werewolf','wolf']])expect(route(f)).toBe(k)
 expect(route('send','group:123')).toBe('group')
 expect(route('message','private:123')).toBe('private')
 expect(route('message','private:123',true)).toBeUndefined()
 expect(route('help')).toBeUndefined()
 expect(ecology('feast_life_plan')).toBe('rest')
 expect(ecology('feast_together')).toBe('meal')
 expect(ecology('feast_life_start')).toBe('daily')
 for(const s of ['私聊正文','电话 1 3 6 8','123-456','https://example.org','mail@example.com','www.example.org','密码内容','abc.cn'])expect(safeTitle(s)).toBe('')
})
