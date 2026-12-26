import {it,expect,vi} from 'vitest'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import type {WorldHost} from 'cortico/core/types.ts'
import {bookmarkPage} from '../src/bookmarks.ts'
import {Notes} from '../src/notes.ts'
import {PocketWorld} from '../src/index.ts'
import {PublicClient} from '../src/surf/network.ts'
import {Reader} from '../src/reader.ts'
import {estimateTokens} from '../src/surf/snapshots.ts'
const resolver=vi.hoisted(()=>vi.fn(async()=>[{address:'8.8.8.8',family:4}]))
vi.mock('node:dns/promises',()=>({lookup:resolver}))

it('拒绝私密页面、登录凭据、嵌套口令和非公开地址',()=>{
 for(const url of ['file:///a','data:text/plain,a','http://127.1','http://[::1]','https://portal.local','https://mail.example.org',
   'https://x:y@example.org','https://example.org:8000','https://example.org/%6cogin','https://example.org/account',
   'https://example.org/?access_token=abc','https://example.org/?%2574oken=abc','https://example.org/?q=token%3Dabc',
   'https://example.org/?redirect=https%3A%2F%2Fx.cn%2F%3Fpwd%3Dy','https://example.org/?X-Amz-Signature=abc',
   'https://example.org/#access_token=abc','https://example.org/?p=1;password=a','https://example.org/?code=abcd',
   'https://m.bilibili.com/video/BV1234567890?token=abc','https://example.org/private/data','https://example.org/?口令=x'])
   expect(bookmarkPage(url,'短标题'),url).toBeUndefined()
 expect(bookmarkPage('https://example.org/a#part','token=abc')?.title).toBe('example.org')
 expect(bookmarkPage('https://player.bilibili.com/player.html?bvid=BV1234567890&p=3&autoplay=1&muted=1&danmaku=0&refer=0','视频'))
   .toEqual({url:'https://www.bilibili.com/video/BV1234567890?p=3',title:'视频'})
 expect(bookmarkPage('https://m.bilibili.com/video/BV1234567890/?p=2&vd_source='+'a'.repeat(32),'视频')?.url)
   .toBe('https://www.bilibili.com/video/BV1234567890?p=2')
})
it('Windows 用 BV 号和分 P 直达内嵌播放器，避免移动详情页要求打开 App',async()=>{
 const root=mkdtempSync('.sandbox-books-')
 const w=new PocketWorld({dataDir:root,botDir:root,cfg:{enabled:true,consoleUrl:''}})
 const edge=vi.fn(async()=>({title:'视频'}))
 const desktop={webOpen:true,page:{url:'https://player.bilibili.com/player.html?bvid=BV1234567890&p=3',title:'External Player - 哔哩哔哩嵌入式外链播放器'},
   send(){},command(){},open(){},close:async()=>{},state:()=>null,edge,leave(){}}
 try{
   await w.start({} as WorldHost);Object.assign(w,{desktop})
   const save=await w.execute('read',{kind:'bookmark',do:'save'})
   expect(save.failed).toBe(false)
   const result=await w.execute('read',{kind:'bookmark',do:'open',id:save.data.id})
   expect(result.failed).toBe(false)
   expect(edge).toHaveBeenCalledWith({kind:'go',url:'https://player.bilibili.com/player.html?bvid=BV1234567890&p=3&autoplay=1&muted=1&danmaku=0&refer=0'},expect.any(AbortSignal))
   expect((await w.execute('read',{kind:'bookmark',do:'list'})).text).toContain('BV1234567890')
 }finally{await w.stop();rmSync(root,{recursive:true})}
})
it('书签在便签库独立持久化，拒绝混合内网解析，重复收藏更新标题，按编号移除',async()=>{
 const root=mkdtempSync('.sandbox-books-'),file=join(root,'notes.sqlite')
 let db=new Notes(file)
 const signal=new AbortController().signal
 try{
   const page={url:'https://example.org/article?page=3',title:'文章'.repeat(50)}
   resolver.mockResolvedValueOnce([{address:'8.8.8.8',family:4},{address:'192.168.0.1',family:4}])
   await expect(db.bookmarks.save(page,signal)).rejects.toThrow()
   await expect(db.bookmarks.save({...page,url:'http://localhost'},signal)).rejects.toThrow()
   expect(db.bookmarks.list()).toEqual([])
   const id=await db.bookmarks.save(page,signal)
   expect(db.bookmarks.list()[0].title.length).toBeLessThanOrEqual(40)
   expect(await db.bookmarks.save({...page,title:'新标题'},signal)).toBe(id)
   db.close();db=new Notes(file)
   expect(db.bookmarks.list()).toEqual([{id,url:page.url,title:'新标题'}])
   expect(db.rev).toBe(0);expect(db.export('json')).toBe('[]')
   db.bookmarks.remove(id)
   expect(db.bookmarks.list()).toEqual([])
 }finally{db.close();rmSync(root,{recursive:true})}
})
it('唯一入口只收藏当前页，模型按编号查看、直达、取消，屏幕回执不超过 200',async()=>{
 const root=mkdtempSync('.sandbox-books-')
 const client=new PublicClient()
 const create=client.operation.bind(client)
 vi.spyOn(client,'operation').mockImplementation((limits,signal)=>{
   const op=create(limits,signal)
   vi.spyOn(op,'get').mockResolvedValue({url:'https://example.org/paper',headers:{'content-type':'text/plain'},status:200,body:Buffer.from('公开文章')})
   return op
 })
 const w=new PocketWorld({dataDir:root,botDir:root,cfg:{enabled:true,consoleUrl:''}},new Reader(client))
 const call=async(op:string,args?:object)=>{
   const {text}=await w.tools()[0].handler({op,app:'browser',args},{} as never) as {text:string}
   if(op!=='page')expect(estimateTokens(text)).toBeLessThanOrEqual(200)
   return JSON.parse(text)
 }
 try{
   await w.start({} as WorldHost)
   expect((await call('open')).actions.bookmark).toContain('save')
   expect((await call('bookmark',{do:'save',url:'https://example.org'})).ok).toBe(false)
   expect((await call('bookmark',{do:'save'})).ok).toBe(false)
   await call('page',{url:'https://example.org/paper'})
   const {id}=await call('bookmark',{do:'save',title:'云朵'})
   expect(id).toBeGreaterThan(0)
   expect(await w.panel('bookmarks')).toMatchObject({saved:id,items:[{id:0,title:'B 站'},{id,title:'云朵'}]})
   const list=await call('bookmark',{do:'list'})
   expect(list.items).toContainEqual({id,title:'云朵'})
   expect(JSON.stringify(list)).not.toContain('https:')
   expect((await call('bookmark',{do:'open',id})).text).toContain('公开文章')
   expect((await call('bookmark',{do:'remove'})).ok).toBe(true)
   expect((await call('bookmark',{do:'list'})).items).toHaveLength(1)
   expect((await call('bookmark',{do:'remove',id:0})).ok).toBe(false)
   expect(w.tools().map(t=>t.name)).toEqual(['pocket_use'])
 }finally{await w.stop();rmSync(root,{recursive:true})}
})
