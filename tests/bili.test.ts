import {expect,it,vi} from 'vitest'
import {PublicClient,requestHeaders,type GetOptions} from '../src/surf/network.ts'
import {Reader,receipt} from '../src/reader.ts'
import {estimateTokens} from '../src/surf/snapshots.ts'
const field=(n:number,b:Buffer|string)=>Buffer.concat([Buffer.from([n*8+2,Buffer.byteLength(b)]),Buffer.from(b)])
const bvid='BV1234567890'
const entry={bvid,aid:1,title:'模拟课程',author:'小云',duration:'2:00'}
const nav={wbi_img:{img_url:'https://img.test/'+ 'a'.repeat(32)+'.png',sub_url:'https://img.test/'+ 'b'.repeat(32)+'.png'}}
const guest={b_3:'test-3',b_4:'test-4'}
it('搜索只给指定的 HTTPS 接口带公开访客信息，复用缓存，区分零条、验证和协议错误',async()=>{
 const client=new PublicClient(),reader=new Reader(client)
 const sent:{path:string,cookie?:string}[]=[]
 let data:unknown={numResults:0,result:null},code=0
 const get=async(url:string,options:GetOptions={})=>{
   const target=new URL(url),path=target.pathname
   sent.push({path,cookie:requestHeaders(options,target).cookie})
   const response=path.endsWith('/spi')?{code:0,data:guest}:path.endsWith('/nav')?{code:-101,data:nav}:{code,data}
   return {url,status:200,headers:{},body:Buffer.from(JSON.stringify(response))}
 }
 const operation=client.operation.bind(client)
 vi.spyOn(client,'operation').mockImplementation((limits,signal)=>Object.assign(operation(limits,signal),{get}))
 const search=()=>reader.read({kind:'bili',q:'猫猫'})
 const empty=await search()
 expect(empty.items).toEqual([])
 expect(JSON.parse(receipt(empty,800)).items).toEqual([])
 expect(empty.nextPage).toBeUndefined()
 data={result:[entry]};expect((await search()).items).toHaveLength(1)
 expect(sent.filter(r=>r.path.endsWith('/spi'))).toHaveLength(1)
 expect(sent.filter(r=>r.path.endsWith('/type')).map(r=>r.cookie)).toEqual(Array(2).fill('buvid3=test-3; buvid4=test-4'))
 expect(sent.filter(r=>!r.path.endsWith('/type')).every(r=>!r.cookie)).toBe(true)
 data={numResults:0,v_voucher:'private-challenge'}
 await expect(search()).rejects.toMatchObject({kind:'access_denied',message:expect.stringContaining('go(url="bili")')})
 data={};await expect(search()).rejects.toMatchObject({kind:'protocol_error'})
 code=-352;await expect(search()).rejects.toThrow('go(url="bili")')
 expect(sent.filter(r=>r.path.endsWith('/type'))).toHaveLength(5)
})
it('访客字段不能借重定向或拼接注入登录信息',()=>{
 const path='/x/web-interface/wbi/search/type'
 const url=new URL('https://api.bilibili.com'+path)
 const options={headers:{cookie:'buvid3='+guest.b_3}}
 expect(requestHeaders(options,url).cookie).toBe(options.headers.cookie)
 for(const other of ['http://api.bilibili.com'+path,'https://example.org'+path,'https://api.bilibili.com/x/web-interface/nav'])
   expect(requestHeaders(options,new URL(other)).cookie).toBeUndefined()
 for(const cookie of ['session=abc','buvid3=test-3; session=x','buvid3=test-3\r\nX-Test: x'])
   expect(requestHeaders({headers:{cookie}},url).cookie).toBeUndefined()
})
it('B站响应解析覆盖混合搜索结果、149 分P、时间轴和热评，不把断网当作成功',async()=>{
 const client=new PublicClient()
 const reader=new Reader(client)
 const op=client.operation({maxDownloadBytes:100000,requestTimeoutMs:9000})
 vi.spyOn(client,'operation').mockImplementation(()=>({...op,signal:new AbortController().signal,
   get:async(url:string)=>{
     const data=url.includes('/nav')?nav
       :url.includes('/finger/spi')?guest
       :url.includes('/search/type')?{result:[{type:'ad'},entry]}
       :url.includes('/reply/')?{cursor:{mode:3,is_end:true},replies:[{rpid:4,ctime:100,like:9,rcount:0,member:{uname:'读者'},content:{message:'讲得清楚'}}]}
       :url.includes('hdslb.com')?{body:[{from:0,to:2,content:'第一节介绍极限'}]}
       :{...entry,owner:{name:'小云'},desc:'学习微积分',pages:Array.from({length:149},(_,i)=>({cid:i+1,page:i+1,part:'单元'+i,duration:6}))}
     const body=url.includes('/subtitle/web/')?field(1,field(3,Buffer.concat([field(3,'zh-Hans'),field(4,'中文'),field(5,'https://i.hdslb.com/caption')]))):Buffer.from(JSON.stringify(url.includes('hdslb.com')?data:{code:0,data}))
     return {status:200,url,headers:{},body}
   },close:()=>{},accountBytes:op.accountBytes}))
 expect((await reader.read({kind:'bili',q:'高数'})).items).toHaveLength(1)
 const info=await reader.read({kind:'info',bvid})
 expect(info.items).toHaveLength(149)
 const brief=receipt(info,800)
 expect(estimateTokens(brief)).toBeLessThanOrEqual(800)
 expect(JSON.parse(brief).items.length).toBeGreaterThan(1)
 let slice=info.projection
 const parts=[]
 for(let n=0;n<149;n++){
   parts.push(...(slice.items??[]))
   if(!slice.cursor)break
   slice=(await reader.read({kind:'info',bvid,cursor:slice.cursor})).projection
 }
 expect(parts).toEqual(info.items)
 expect((await reader.read({kind:'subtitles',bvid,p:2})).page).toBe(2)
 await expect(reader.read({kind:'subtitles',bvid,cid:2,p:3})).rejects.toThrow('不一致')
 expect((await reader.read({kind:'subtitles',bvid,cid:2})).text).toContain('第一节介绍极限')
 expect(await reader.nearby(bvid,1,1,new AbortController().signal)).toContain('第一节介绍极限')
 expect(await reader.nearby(bvid,1,109,new AbortController().signal)).toBe('')
 expect((await reader.read({kind:'comments',bvid})).text).toContain('讲得清楚')
})
