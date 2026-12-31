import {expect,it,vi} from 'vitest'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {PocketWorld,slots} from '../src/index.ts'
import type {WorldHost} from 'cortico/core/types.ts'
import {estimateTokens} from '../src/surf/snapshots.ts'

function lab(consoleUrl=''){
 const dir=mkdtempSync('.sandbox-apps-')
 const world=new PocketWorld({dataDir:dir,botDir:dir,cfg:{enabled:true,consoleUrl}})
 const call=async(op:string,app?:string,args?:object)=>{
   const result=await world.tools()[0].handler({op,app,args},{} as never) as {text:string}
   expect(estimateTokens(result.text)).toBeLessThanOrEqual(200)
   return JSON.parse(result.text)
 }
 return {world,call,dir,stop:async()=>{await world.stop();rmSync(dir,{recursive:true})}}
}
it('关机、桌面与当前应用逐层展开；改名持久化，工具和提示前缀恒定',async()=>{
 const {world:w,call,stop}=lab()
 const prefix=()=>{
   const doc=w.webUi().promptDocs![0]
   const env=readFileSync(doc.path,'utf8')
   expect(doc.vars).toEqual([])
   expect(w.envPromptVars()).toEqual({})
   expect(Buffer.byteLength(env)).toBeLessThanOrEqual(950)
   for(const term of ['browser','cowatch','watch','stickers','notes','memory','clock','about','rename','左下角','表情抽屉'])expect(env).toContain(term)
   return Buffer.from(JSON.stringify([w.tools(),env,w.envPromptVars()]))
 }
 try{
   const first=prefix()
   await w.start({} as WorldHost)
   const rest=await call('state')
   expect(rest).toMatchObject({ok:true,phase:'rest',summary:'手机已收起',switch:expect.stringContaining('open')})
   expect(rest.apps).toContain('notes 便签')
   const home=await call('open')
   expect(home).toMatchObject({ok:true,app:'home',apps:rest.apps,switch:rest.switch})
   expect(home.apps).toContain('notes 便签')
   const notes=await call('open','notes')
   expect(prefix()).toEqual(first)
   expect(notes.rev).toBe(0)
   expect(notes.actions.save).toContain('requestId')
   expect(notes.actions).not.toHaveProperty('play')
   expect((await call('open','browser')).actions).toHaveProperty('watch')
   expect(await call('open','memory')).not.toHaveProperty('items')
   expect((await call('save','memory',{rev:0,text:'不可越权',requestId:'x'})).ok).toBe(false)
   expect((await call('rename','about',{name:'  星云 · iQOO  '})).name).toBe('星云 · iQOO')
   expect((await call('rename',undefined,{name:'a\nb'})).ok).toBe(false)
   expect((await call('close')).phase).toBe('rest')
   await w.stop();await w.start({} as WorldHost)
   expect(await w.panel('state')).toMatchObject({name:'星云 · iQOO',rev:0})
   expect(prefix()).toEqual(first)
 }finally{await stop()}
})
it('扩展应用可挂载、演出、限定动作与卸载，旁路不调用处理器、不发送模型回执',async()=>{
 const {world:w,call,stop}=lab()
 const run=vi.fn(), events:string[]=[]
 try{
   await w.start({} as WorldHost)
   w.subscribe(e=>events.push(String(e.type)))
   const before=JSON.stringify(w.tools())
   const remove=w.apps.register({id:slots.messages,name:'消息',icon:'message-circle',
     actions:[{op:'find',label:'查找',input:'联系人'}],render:()=>({title:'消息',text:'沙盒'}),run})
   expect(()=>w.apps.link('alarm_list','qq')).toThrow()
   await w.panel('rhythm',{value:{start:0,end:0}})
   w.apps.link('qq_send','qq')
   w.onRunPhase({state:'tools',running:['qq_send'],enteredAt:'now'})
   await Promise.resolve()
   expect(w.phone.state().app).toBe('qq')
   expect(events).not.toContain('receipt')
   expect(run).not.toHaveBeenCalled()
   expect((await call('open')).apps).toContain('qq 消息')
   expect((await call('open','qq')).text).toBe('沙盒')
   expect((await call('unlisted','qq')).ok).toBe(false)
   expect((await call('find','qq',{q:'星星'})).ok).toBe(true)
   expect(run).toHaveBeenCalledOnce()
   expect(JSON.stringify(w.tools())).toBe(before)
   remove()
   expect(await call('open','qq')).toMatchObject({ok:true,app:'qq',actions:{}})
   expect((await call('find','qq',{q:'星星'})).ok).toBe(false)
   expect(w.apps.mapped('qq_send')).toBeUndefined()
 }finally{await stop()}
})
it.each(['inactive','missing','offline','duo'])('原生桌宠 %s 时不访问姿态和伴随包，仍可独立打开',async mode=>{
 const {world:w,dir,call,stop}=lab('http://127.0.0.1:12345')
 const fetcher=vi.fn(async()=>{
   if(mode==='offline')throw Error('offline')
   return Response.json({worlds:mode==='missing'?[]:mode==='duo'?[{id:'desktop-pet',status:'inactive'},{id:'duo-stage',status:'active'}]:[{id:'desktop-pet',status:mode}]})
 })
 const pack=join(dir,'figures','gemini-pet-pocket')
 mkdirSync(pack,{recursive:true});writeFileSync(join(pack,'pocket-state.json'),'{}')
 const latestCursor=vi.fn(()=>1)
 try{
   vi.stubGlobal('fetch',fetcher)
   await w.start({store:{latestCursor}} as unknown as WorldHost)
   w.onRunPhase({state:'tools',running:['pet_move_to'],enteredAt:'now'})
   await call('open','notes')
   expect(w.phone.state()).toMatchObject({mode:'idle',app:'notes'})
   expect(await w.panel('state')).toMatchObject({standalone:true})
   expect(readFileSync(join(pack,'pocket-state.json'),'utf8')).toBe('{}')
   expect(latestCursor).not.toHaveBeenCalled()
   expect(fetcher).toHaveBeenCalledTimes(1)
 }finally{vi.unstubAllGlobals();await stop()}
})

it('装满自定义应用仍能按预算翻完桌面目录，已卸载项不占位置',async()=>{
 const {world:w,call,stop}=lab()
 try{
   await w.start({} as WorldHost)
   for(let i=0;i<40;i++)w.apps.add({name:'自定义应用'+i,url:'https://example.org/apps/'+i})
   const hidden=w.apps.list().find(a=>a.name==='自定义应用12')!
   w.apps.install(hidden.id,false)
   let page=await call('open')
   const labels:string[]=[]
   for(let n=0;n<50;n++){
     expect(page.apps?.length).toBeGreaterThan(0)
     labels.push(...page.apps)
     if(!page.next)break
     expect(page.next.args.offset).toBe(labels.length)
     page=await call(page.next.op,'store',page.next.args)
   }
   expect(labels).toEqual(w.apps.list().map(a=>a.id+' '+a.name))
   expect(labels.join(' ')).not.toContain(hidden.id)
 }finally{await stop()}
})
