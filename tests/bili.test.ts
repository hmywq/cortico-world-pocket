import {expect,it,vi} from 'vitest'
import {PublicClient} from '../src/surf/network.ts'
import {Reader,receipt} from '../src/reader.ts'
import {estimateTokens} from '../src/surf/snapshots.ts'
const field=(n:number,b:Buffer|string)=>Buffer.concat([Buffer.from([n*8+2,Buffer.byteLength(b)]),Buffer.from(b)])
const bvid='BV1234567890'
const entry={bvid,aid:1,title:'模拟课程',author:'小云',duration:'2:00'}
it('B站响应解析覆盖混合搜索结果、149 分P、时间轴和热评，不把断网当作成功',async()=>{
 const client=new PublicClient()
 const reader=new Reader(client)
 const op=client.operation({maxDownloadBytes:100000,requestTimeoutMs:9000})
 vi.spyOn(client,'operation').mockImplementation(()=>({...op,signal:new AbortController().signal,
   get:async(url:string)=>{
     const data=url.includes('/nav')?{wbi_img:{img_url:'https://img.test/'+ 'a'.repeat(32)+'.png',sub_url:'https://img.test/'+ 'b'.repeat(32)+'.png'}}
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
