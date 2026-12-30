import {expect,it,vi} from 'vitest'
import {PublicClient,requestHeaders,type GetOptions} from '../src/surf/network.ts'
import {BiliClient,parseSubtitleTracks} from '../src/surf/bili.ts'
import {Reader,receipt} from '../src/reader.ts'
import {estimateTokens} from '../src/surf/snapshots.ts'
const field=(n:number,b:Buffer|string)=>Buffer.concat([Buffer.from([n*8+2,Buffer.byteLength(b)]),Buffer.from(b)])
const bvid='BV1234567890'
const entry={bvid,aid:1,title:'模拟课程',author:'小云',duration:'2:00'}
const nav={wbi_img:{img_url:'https://img.test/'+ 'a'.repeat(32)+'.png',sub_url:'https://img.test/'+ 'b'.repeat(32)+'.png'}}
const guest={b_3:'test-3',b_4:'test-4'}

it.each([-352,0,-412,429])('听歌仅在分区 -352 时用同一访客补一次公开搜索，次次受限即停止 (%i)',async code=>{
 const client=new PublicClient(),reader=new Reader(client)
 const sent:(string|null)[]=[],visitors=new Set<string>()
 const operation=client.operation.bind(client)
 vi.spyOn(client,'operation').mockImplementation((limits,signal)=>{
   const op=operation(limits,signal)
   vi.spyOn(op,'get').mockImplementation(async(url,options={})=>{
     const u=new URL(url),search=u.pathname.endsWith('/type')
     if(search){
       sent.push(u.searchParams.get('tids'))
       visitors.add(requestHeaders(options,u).cookie)
       expect(u.searchParams.get('keyword')).toBe('晴天')
     }
     const body=!search?{code:0,data:u.pathname.endsWith('/spi')?guest:nav}:
       sent.length===1&&[0,-352].includes(code)?{code:-352}:
       {code,data:{result:[{...entry,title:'晴天'}]}}
     return {url,status:search&&code===429?429:200,headers:{},body:Buffer.from(JSON.stringify(body))}
   })
   return op
 })
 const result=reader.musicVideos('晴天',new AbortController().signal)
 if(code===0)expect(await result).toMatchObject([{bvid,title:'晴天'}])
 else await expect(result).rejects.toMatchObject({kind:'access_denied'})
 expect(sent).toEqual([0,-352].includes(code)?['3',null]:['3'])
 expect(visitors.size).toBe(1)
})

const track=(bytes:Buffer)=>field(1,field(3,bytes))
const subtitleUrl=field(5,'https://i.hdslb.com/sub')
const chinese=track(Buffer.concat([field(3,'zh-Hans'),subtitleUrl]))
it('空字幕目录可以包含未知定长字段和合法的最大 uint64',()=>{
 expect(parseSubtitleTracks(field(1,''))).toEqual([])
 const extra=Buffer.from([13,1,2,3,4,8,...Array(9).fill(255),1])
 expect(parseSubtitleTracks(field(1,extra))).toEqual([])
})
it.each([
 ['缺少目录',Buffer.alloc(0)],
 ['字段截断',Buffer.from([10,2,26])],
 ['缺少地址',track(field(3,'zh-Hans'))],
 ['语言不是 UTF-8',track(Buffer.concat([field(3,Buffer.from([255])),subtitleUrl]))],
 ['语言误用 fixed32',track(Buffer.concat([Buffer.from([29]),Buffer.from('test'),subtitleUrl]))],
 ['整数超过 uint64',field(1,Buffer.from([8,...Array(9).fill(128),2]))],
] as const)('字幕协议错误：%s',(_,bytes)=>{
 expect(()=>parseSubtitleTracks(bytes)).toThrow(expect.objectContaining({kind:'protocol_error'}))
})

function subtitleFixture(tracks:Buffer[],body:unknown[]){
 const op=new PublicClient().operation({maxDownloadBytes:100000,requestTimeoutMs:9000})
 const video={...entry,owner:{name:'小云'},pages:[{page:1,cid:1,part:'第一节',duration:60}]}
 const directory=vi.fn(()=>tracks.shift()??field(1,''))
 const captions=vi.fn(()=>Buffer.from(JSON.stringify({body})))
 vi.spyOn(op,'get').mockImplementation(async url=>{
   const {hostname,pathname}=new URL(url)
   const bytes=pathname.endsWith('/subtitle/web/view')?directory():hostname==='i.hdslb.com'?captions():
     Buffer.from(JSON.stringify({code:0,data:pathname.endsWith('/nav')?nav:video}))
   return {url,status:200,headers:{},body:bytes}
 })
 const read=()=>new BiliClient().read({bvid},op,30,{maxSubtitleRetries:1,subtitleRetryDelayMs:0}).finally(()=>op.close())
 return {read,directory,captions}
}
it('字幕目录连续为空时按上限重试，不下载正文',async()=>{
 const {read,directory,captions}=subtitleFixture([],[])
 await expect(read()).rejects.toMatchObject({kind:'no_subtitle'})
 expect(directory).toHaveBeenCalledTimes(2)
 expect(captions).not.toHaveBeenCalled()
})
it('重试取到字幕后过滤空白，恰好到分组边界时另起一段',async()=>{
 const {read,directory}=subtitleFixture([field(1,''),chinese],[
   {from:0,to:1,content:'开头'},{from:4,to:7,content:'  '},{from:30,to:32,content:'后半段'}
 ])
 const result=await read()
 expect(directory).toHaveBeenCalledTimes(2)
 expect(result.sentenceTimes).toEqual([{from:0,to:1},{from:30,to:32}])
 expect(result.units).toMatchObject([{startSec:0,endSec:1},{startSec:30,endSec:32}])
})
it.each([[-1,1],[2,1],['0',1]])('字幕时间 %s 到 %s 无效时直接报协议错误，不重试',async(from,to)=>{
 const {read,directory}=subtitleFixture([chinese],[{from,to,content:'示例'}])
 await expect(read()).rejects.toMatchObject({kind:'protocol_error'})
 expect(directory).toHaveBeenCalledOnce()
})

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
