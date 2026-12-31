import {it,expect,vi} from 'vitest'
import {mkdtempSync,rmSync,mkdirSync,readFileSync,writeFileSync,linkSync,symlinkSync,renameSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {Server} from 'node:http'
import type {WorldHost} from 'cortico/core/types.ts'
import {PocketWorld} from '../src/index.ts'
import {Shelf} from '../src/shelf.ts'
import {Library,byteRange} from '../src/library.ts'
import {MediaServer} from '../src/media-server.ts'
import {ShellPlayer} from '../src/player.ts'
import type {Desktop} from '../src/desktop.ts'
import * as network from '../src/surf/network.ts'
import {Reader} from '../src/reader.ts'

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
async function setup(old=false){
 const path=resolve(mkdtempSync('.sandbox-wave-'))
 const w=new PocketWorld({botDir:path,dataDir:path,cfg:{enabled:true,consoleUrl:''}},new Reader())
 if(old){
   mkdirSync(join(path,'pocket'))
   const db=new DatabaseSync(join(path,'pocket','notes.sqlite'))
   db.exec("CREATE TABLE handset(singleton INTEGER PRIMARY KEY,name TEXT);INSERT INTO handset VALUES(1,'旧款月光')")
   db.close()
 }
 const start=()=>w.start({} as WorldHost)
 await start()
 const call=async(op:string,app?:string,args?:object)=>{
   const res=await w.tools()[0].handler({op,app,args},{} as never) as {text:string}
   return JSON.parse(res.text)
 }
 const install=(id:string,on:boolean)=>w.panel('catalog',{op:'install',id,on})
 return {w,start,call,install,stop:async()=>{await w.stop();rmSync(path,{recursive:true,force:true})}}
}

it('升级保留设备名、完整应用和旧表，装卸不丢历史、不泄漏动作、不影响前缀',async()=>{
 const {w,call,install,start,stop}=await setup(true)
 try{
   const schema=JSON.stringify(w.tools())
   expect((await w.panel('state') as {name:string}).name).toBe('旧款月光')
   for(const a of ['music','footprint','memory','stickers','notes','browser','cinema'])expect(w.apps.has(a)).toBe(true)
   expect((await call('save','notes',{text:'月亮',requestId:'keep',rev:0})).ok).toBe(true)
   await install('notes',false)
   expect((await call('open')).apps.join(' ')).not.toContain('notes')
   expect((await call('open','notes')).ok).toBe(false)
   expect((await call('notes')).ok).toBe(false)
   expect((await call('save',undefined,{text:'错误',requestId:'reject',rev:1})).ok).toBe(false)
   await install('cinema',false)
   expect((await call('cinema',undefined,{do:'list'})).ok).toBe(false)
   await install('qq',false)
   expect(w.apps.has('qq')).toBe(false)
   for(const a of ['store','about'])await expect(install(a,false)).rejects.toThrow()
   await w.stop();await start()
   expect(w.apps.has('notes')).toBe(false)
   await install('notes',true)
   expect((await call('notes')).items[0].text).toBe('月亮')
   expect(JSON.stringify(w.tools())).toBe(schema)
 }finally{await stop()}
})
it('卸载听歌后面板不能唤起或操作播放器，原站另需浏览器',async()=>{
 const {w,install,stop}=await setup()
 const official={op:'official',bvid:'ne:1'}
 try{
   await install('browser',false)
   await expect(w.panel('music',official)).rejects.toThrow('请先安装浏览器')
   await install('music',false)
   const before=w.phone.state()
   for(const arg of [{op:'list'},{op:'search',q:'海风',source:'local'},{op:'play',bvid:'ne:1'},
     {op:'playlist'},{op:'resume'},{op:'next'},{op:'prev'},{op:'import',name:'歌.mp3',size:2},official]){
     await expect(w.panel('music',arg),arg.op).rejects.toThrow('请先安装听歌')
   }
   expect(w.phone.state()).toEqual(before)
   await install('music',true)
   expect(await w.panel('music',{op:'list'})).toMatchObject({status:'idle',local:[]})
 }finally{await stop()}
})
it('新装仅推荐集，自定义应用图标持久、网址仅供隔离视口，插件上架与注册分开',async()=>{
 const {w,call,install,start,stop}=await setup()
 try{
   expect(w.apps.has('music')).toBe(true)
   expect(w.apps.has('footprint')).toBe(true)
   await install('music',false)
   expect(w.apps.has('music')).toBe(false)
   expect(w.apps.has('cinema')).toBe(true)
   await install('music',true)
   const run=vi.fn()
   const entry={id:'sample',name:'示例',icon:'image' as const,actions:[{op:'hello',label:'问好'}],run,render:()=>({title:'示例',text:'你好'})}
   const off=w.apps.offer(entry)
   expect(w.apps.has('sample')).toBe(false)
   expect((await call('hello','sample')).ok).toBe(false)
   await install('sample',true)
   expect((await call('hello','sample')).text).toBe('你好')
   await install('sample',false)
   expect((await call('hello','sample')).ok).toBe(false)
   expect(run).toHaveBeenCalledOnce()
   off()
   const add=(url:string)=>w.panel('catalog',{op:'add',app:{name:'星图',url,image:png,icon:'heart'}})
   for(const bad of ['javascript:alert(1)','file:///secret','https://127.0.0.1/','http://example.org/sky','https://example.org/a?key=private','https://example.org/#auth=hidden'])await expect(add(bad)).rejects.toThrow()
   const dns=vi.spyOn(network,'publicAddresses').mockResolvedValue([{address:'93.184.216.34',family:4}])
   await add('https://example.org/sky')
   const id=w.apps.list().find(a=>a.name==='星图')!.id
   expect(await w.panel('catalog',{op:'launch',id})).toMatchObject({native:false,url:'https://example.org/sky'})
   dns.mockRestore()
   expect(JSON.stringify(await call('open',id))).not.toContain('example.org')
   await w.stop();await start()
   expect(w.apps.web(id)?.icon).toBe('heart')
   expect(await w.panel('layout')).toMatchObject({icons:{[id]:png}})
   await install(id,false)
   await expect(w.panel('catalog',{op:'launch',id})).rejects.toThrow()
 }finally{await stop()}
})
it('壁纸、图标、名称、显隐、顺序、Dock、透明度重开可恢复，拒绝无效图与重复槽位',async()=>{
 const {w,start,call,stop}=await setup()
 try{
   const value={order:['clock','notes'],hidden:['qq'],dock:['clock','browser',null,'notes'],names:{notes:'月光'},icons:{clock:png},opacity:36,glass:45,blur:5,shade:40}
   await w.panel('layout',{value})
   for(const invalid of [{dock:['qq','qq',null,null]},{icons:{about:'data:image/svg+xml,<script>'}},{glass:-1},{opacity:101}])
     await expect(w.panel('layout',{value:invalid})).rejects.toThrow()
   await call('set_wallpaper','about',{wall:'sunset'})
   await w.stop();await start()
   expect(await w.panel('layout')).toEqual(value)
   expect(await w.panel('theme')).toMatchObject({wall:'sunset'})
   expect(await w.panel('state')).toMatchObject({rev:0})
 }finally{await stop()}
})

it('只读挂载，嵌套影片、范围与尾段、HEAD、目录外链接、文件替换和卸载失效',async()=>{
 const path=resolve(mkdtempSync('.sandbox-film-'))
 const db=new DatabaseSync(':memory:'),lib=new Library(path,new Shelf(db)),server=new MediaServer(lib)
 const movies=join(path,'movies-a'),outside=join(path,'outside')
 mkdirSync(movies);mkdirSync(outside);mkdirSync(join(movies,'sub'))
 const f=join(movies,'sub','短片.mp4')
 writeFileSync(f,'0123456789')
 writeFileSync(join(outside,'private.mp4'),'private')
 writeFileSync(join(movies,'info.txt'),'info')
 symlinkSync(outside,join(movies,'linked'),'junction')
 linkSync(join(outside,'private.mp4'),join(movies,'hard.mp4'))
 try{
   await server.start();await lib.mount(movies)
   expect(lib.list()).toEqual([{id:expect.any(String),title:'短片',type:'local'}])
   const url=server.local(lib.list()[0].id)
   expect(url).not.toContain('短片')
   const partial=await fetch(url,{headers:{Range:'bytes=2-5'}})
   expect(partial.status).toBe(206)
   expect(partial.headers.get('content-range')).toBe('bytes 2-5/10')
   expect(await partial.text()).toBe('2345')
   expect(await (await fetch(url,{headers:{Range:'bytes=-3'}})).text()).toBe('789')
   expect((await fetch(url,{method:'HEAD'})).headers.get('content-length')).toBe('10')
   expect((await fetch(url,{method:'POST'})).status).toBe(405)
   expect((await fetch(url,{headers:{Range:'bytes=13-'}})).status).toBe(416)
   for(const p of ['..%2foutside%2fprivate.mp4','..%5Cprivate.mp4','../outside/private.mp4','info.txt'])
     expect((await fetch(server.local(p))).status).toBe(404)
   renameSync(f,f+'.old');writeFileSync(f,'replacement')
   expect((await fetch(url)).status).toBe(404)
   await lib.scan()
   const replacement=server.local(lib.list()[0].id)
   await lib.unmount(lib.folders()[0].id)
   expect((await fetch(replacement)).status).toBe(404)
   expect(readFileSync(f,'utf8')).toBe('replacement')
 }finally{server.close();db.close();rmSync(path,{recursive:true,force:true})}
})
it('拒绝越界与多段 Range，末尾越界截短',()=>{
 for(const h of ['bytes=-','bytes=-0','bytes=5-4','items=0-1','bytes=0-1,2-3','bytes=123456789123456789-'])
   expect(byteRange(h,10)).toBeUndefined()
 expect(byteRange('bytes=3-99',10)).toEqual({start:3,end:9})
})
it('仅用 pocket_use 点片，续播、手记、切屏、拒绝模型代挂目录和开启陪看',async()=>{
 const {w,call,stop}=await setup()
 try{
   expect(w.tools().map(i=>i.name)).toEqual(['pocket_use'])
   expect((await call('open','cinema')).actions.cinema).toContain('shape')
   const film=await w.panel('cinema',{op:'import',name:'test.webm',size:10}) as {url:string}
   const upload=await fetch(film.url,{method:'POST',body:'0123456789'})
   expect(upload.status).toBe(201)
   expect((await fetch(film.url,{method:'POST',body:'0123456789'})).status).toBe(404)
   const {items}=await call('cinema','cinema',{do:'list'})
   expect(items[0].title).toBe('test')
   expect(JSON.stringify(items)).not.toContain('media/')
   const id=items[0].id
   const choose=()=>call('cinema','cinema',{do:'play',id})
   expect((await choose()).ok).toBe(true)
   const {now}=await w.panel('cinema',{op:'list'}) as {now:{key:string}}
   const media={bvid:'',page:1,seconds:32,duration:99,frames:44,title:'',paused:false,ended:false,wide:false,browser:0}
   await w.panel('cinema',{op:'progress',key:now.key,media})
   expect((await call('cinema','cinema',{do:'note',text:'我喜欢这个镜头'})).ok).toBe(true)
   expect((await choose()).from).toBe(32)
   for(const mode of ['portrait','landscape','theater'])
     expect(await call('cinema','cinema',{do:'shape',mode})).toMatchObject({ok:true,shape:mode})
   expect((await call('cinema','cinema',{do:'mount',path:'../'})).ok).toBe(false)
   expect((await call('cowatch','browser',{on:true})).ok).toBe(false)
   expect((await call('cinema','cinema',{do:'play',id:'../'})).ok).toBe(false)
 }finally{await stop()}
})
it('兼容 QAQ 的公开片单格式，去重、坏行整包拒绝、编辑分类与删除',async()=>{
 const {w,stop}=await setup()
 const row={title:'海边',genre:'风景',source_url:'https://example.org/sea.mp4'}
 const pack=(movies:object[])=>w.panel('cinema',{op:'pack',json:JSON.stringify({movies})})
 const list=async()=>((await w.panel('cinema',{op:'list'})) as {books:{id:string,group:string}[]}).books
 try{
   await expect(pack([row,{...row,source_url:'file:///etc/movie.mp4'}])).rejects.toThrow()
   expect(await list()).toEqual([])
   expect(await pack([row,row])).toEqual({added:1})
   const [book]=await list()
   expect(book.group).toBe('风景')
   await w.panel('cinema',{op:'bookmark',item:{id:book.id,title:'海上',url:row.source_url,group:'旅行'}})
   expect((await list())[0].group).toBe('旅行')
   await w.panel('cinema',{op:'remove',id:book.id})
   expect(await list()).toEqual([])
 }finally{await stop()}
})
it('BV 播放复用同一个手机视口，横屏不创建窗口，独立进程只接受音频参数',async()=>{
 const edge=vi.fn(),command=vi.fn(),leave=vi.fn()
 const host={edge,command,leave,webOpen:true} as unknown as Desktop
 const player=new ShellPlayer(()=>host,()=>new AbortController().signal)
 await player.open('BV1234567890',2)
 expect(edge).toHaveBeenCalledWith({kind:'go',url:expect.stringContaining('bvid=BV1234567890&p=2')},expect.any(AbortSignal))
 player.control('zoom')
 expect(command).toHaveBeenCalledWith('rotate')
 await player.close()
 expect(leave).toHaveBeenCalledOnce()
 const cs=(f:string)=>readFileSync('integrations/windows/'+f+'.cs','utf8')
 expect(cs('EdgeBrowser')).not.toMatch(/new (Cinema|Form)|\.Show\(phone\)/)
 expect(cs('PocketPlayer')).toContain('args[4]!="music"')
 expect(cs('PocketPlayer')).toContain('Opacity=0')
 expect(cs('PhoneLayout')).toContain('"portrait","landscape","theater"')
})

it('星璃为首图，壁纸 6 MiB 通过，超一字节拒绝，旧图不受影响',async()=>{
 const {w,stop}=await setup()
 try{
   expect(await w.panel('theme')).toEqual({wall:'xingli',mode:'light'})
   const bytes=Buffer.from(png.split(',')[1],'base64')
   const wallpaper=(size:number)=>'data:image/png;base64,'+Buffer.concat([bytes.subarray(0,-12),Buffer.alloc(size-bytes.length),bytes.subarray(-12)]).toString('base64')
   const max=6*1024*1024
   await w.panel('theme',{image:wallpaper(max)})
   await expect(w.panel('theme',{image:wallpaper(max+1)})).rejects.toThrow()
   expect((await w.panel('theme') as {image:string}).image.length).toBe(wallpaper(max).length)
 }finally{await stop()}
})
it('轻量事件只给应用、动作、序号，订阅可撤销，原生回环可显式关闭',async()=>{
 const path=resolve(mkdtempSync('.sandbox-events-'))
 const w=new PocketWorld({botDir:path,dataDir:path,cfg:{enabled:true,consoleUrl:'auto',localConsole:false}})
 const calls=vi.spyOn(globalThis,'fetch')
 const seen=vi.fn()
 try{
   await w.start({} as WorldHost)
   const off=w.onActivity(seen)
   await w.panel('preview-app',{app:'notes'})
   expect(seen).toHaveBeenCalledWith({app:'notes',action:'tab',sequence:expect.any(Number)})
   off()
   await w.panel('preview-app',{app:'clock'})
   expect(seen).toHaveBeenCalledOnce()
   expect(calls).not.toHaveBeenCalled()
 }finally{calls.mockRestore();await w.stop();rmSync(path,{recursive:true,force:true})}
})

it('自定义地址仅允许公开 HTTPS，不接收密钥、回环或目录参数，公共搜索走已有读取器',async()=>{
 const {w,call,stop}=await setup()
 const read=vi.spyOn(Reader.prototype,'read').mockResolvedValue({items:[{bvid:'BV1234567890',title:'山谷'}]} as never)
 try{
   const data=await call('cinema','cinema',{do:'search',q:'山谷'})
   expect(data.items).toEqual([{bvid:'BV1234567890',title:'山谷'}])
   expect(read).toHaveBeenCalledWith({kind:'bili',q:'山谷'},expect.any(AbortSignal))
   for(const url of ['http://example.org','https://127.0.0.1/','https://example.org/?api_key=a','file:///private'])
     await expect(w.panel('cinema',{op:'bookmark',item:{url,title:'电影',group:'测试'}})).rejects.toThrow()
   await expect(w.panel('cinema',{op:'mount',path:'../'})).rejects.toThrow()
   expect(await w.panel('cinema',{op:'list'})).toMatchObject({books:[]})
 }finally{read.mockRestore();await stop()}
})

it('本机媒体服务遇到浏览器禁用的动态端口时重新分配，上传地址仍可访问',async()=>{
 const db=new DatabaseSync(':memory:'),server=new MediaServer(new Library('.',new Shelf(db)))
 const address=vi.spyOn(Server.prototype,'address').mockReturnValueOnce({address:'127.0.0.1',family:'IPv4',port:6000})
 try{
   const port=await server.start()
   expect(port).not.toBe(6000)
   const url=server.upload('absent')
   expect(new URL(url).origin).toBe('http://127.0.0.1:'+port)
   expect((await fetch(url)).status).toBe(404)
 }finally{address.mockRestore();server.close();db.close()}
})
