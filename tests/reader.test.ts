import {test, expect,vi} from 'vitest'
import {Reader,receipt} from '../src/reader.ts'
import {estimateTokens} from '../src/surf/snapshots.ts'
import {PublicClient} from '../src/surf/network.ts'
const reader=new Reader()
test.each(['screenshot','image'])('入口拒绝 %s',async mode=>{
  await expect(reader.read({kind:'page',url:'https://example.org',mode})).rejects.toThrow('参数')
})
test.each(['http://127.0.0.1','http://localhost','file:///etc/passwd','http://[::1]','https://name:hi@example.com'])('拒绝 %s',async url=>{
  await expect(reader.read({kind:'page',url})).rejects.toThrow()
})
test('DNS 解出内网也拒绝',async()=>{
  const client=new PublicClient(async()=>[{address:'10.0.0.8',family:4}])
  await expect(new Reader(client).read({kind:'page',url:'https://example.org'})).rejects.toMatchObject({kind:'address_denied'})
})
test('七条搜索标记和链接一起返回，超预算按完整标记续读',()=>{
 const links=Array.from({length:7},(_,i)=>({id:'L'+(i+1),url:'https://example.org/'+i+'x'.repeat(156)}))
 const body=links.map(l=>'星璃🔎 ['+l.id+']\n').join('')
 for(const cap of [800,240]){
   let offset=0,ids:string[]=[]
   do{
     const out=receipt({ok:true,text:body.slice(offset),links,offset},cap)
     expect(estimateTokens(out)).toBeLessThanOrEqual(cap)
     const data=JSON.parse(out)
     const keys=[...data.text.matchAll(/\[(L\d+)\]/g)].map(m=>m[1])
     expect(data.links.map((l:{id:string})=>l.id)).toEqual(keys)
     expect(data.text).not.toMatch(/\[L?\d*$/)
     ids.push(...keys)
     if(!data.more)break
     expect(data.next).toBeGreaterThan(offset)
     offset=data.next
   }while(offset<body.length)
   expect(ids).toEqual(links.map(l=>l.id))
 }
})
test('正文、超长回执与伪装图片拒绝',async()=>{
  const client=new PublicClient()
  const op=client.operation({requestTimeoutMs:15000,maxDownloadBytes:10000})
  vi.spyOn(client,'operation').mockReturnValue(op)
  const r=new Reader(client)
  vi.spyOn(op,'get').mockResolvedValueOnce({url:'https://example.org',headers:{'content-type':'text/html'},status:200,body:Buffer.from('<article><p>口袋手机纯文字</p><script>danger</script></article>')})
    .mockResolvedValueOnce({url:'https://example.org',headers:{'content-type':'image/png'},status:200,body:Buffer.from('image')})
  const args={kind:'page',url:'https://example.org'}
  const p=await r.read(args)
  expect(p.text).toContain('口袋手机');expect(p.text).not.toContain('danger')
  await expect(r.read(args)).rejects.toThrow('格式')
  for(const cap of [200,800]){
    const m=receipt({ok:true,text:'星璃🌟'.repeat(4000)},cap)
    expect(estimateTokens(m)).toBeLessThanOrEqual(cap)
    expect(JSON.parse(m).more).toBe(true)
  }
})
test('只读游标绑定原页，续读不重复下载，跨页错配和无效链接均拒绝',async()=>{
  const client=new PublicClient()
  const get=vi.fn(async(url:string)=>({url,status:200,headers:{'content-type':'text/html'},body:Buffer.from('<article><p><a href="/doc">说明</a>'+('内容🌟'.repeat(3600))+'</p></article>')}))
  vi.spyOn(client,'operation').mockImplementation(()=>({signal:new AbortController().signal,get,close:()=>{}} as unknown as ReturnType<PublicClient['operation']>))
  const r=new Reader(client)
  const a=await r.read({kind:'page',url:'https://example.com',mode:'auto'})
  expect(a.projection.text).toContain('[L1]')
  expect(a.projection.cursor).toBeTruthy()
  const b=await r.read({kind:'page',pageRef:a.pageRef,cursor:a.projection.cursor})
  expect(a.projection.text!+b.projection.text!).toBe(a.text.slice(0,a.projection.text!.length+b.projection.text!.length))
  expect(get).toHaveBeenCalledOnce()
  const child=await r.read({kind:'page',pageRef:a.pageRef,linkId:'L1'})
  expect(get).toHaveBeenLastCalledWith('https://example.com/doc')
  await expect(r.read({kind:'page',pageRef:child.pageRef,cursor:a.projection.cursor})).rejects.toThrow('不匹配')
  await expect(r.read({kind:'page',pageRef:child.pageRef,linkId:'L9'})).rejects.toThrow('编号')
  r.clear()
  await expect(r.read({kind:'page',pageRef:a.pageRef})).rejects.toThrow('释放')
})
test('空正文 auto 自动走视觉，text 不抓图，附件不进入文字投影',async()=>{
  const client=new PublicClient()
  const get=async(url:string)=>({url,status:200,headers:{'content-type':'text/html'},body:Buffer.from('<body><script src="a.js"></script></body>')})
  vi.spyOn(client,'operation').mockImplementation(()=>({signal:new AbortController().signal,get,close:()=>{}} as unknown as ReturnType<PublicClient['operation']>))
  const r=new Reader(client)
  const visual=vi.fn(async()=>({title:'动态页',bytes:Buffer.alloc(2100,123),pages:2}))
  const p=await r.read({kind:'page',url:'https://example.org'},undefined,visual)
  expect(p.attachment?.bytes.length).toBe(2100)
  expect(JSON.stringify(p.projection)).not.toContain('123,123')
  await expect(r.read({kind:'page',url:'https://example.org',mode:'text'},undefined,visual)).rejects.toThrow('正文')
  expect(visual).toHaveBeenCalledOnce()
})
test('萌娘百科编号走公开词条接口读取完整正文，普通网页不带入登录态',async()=>{
  const client=new PublicClient()
  const get=vi.fn(async(url:string)=>{
    const pages={'3':{title:'手账',fullurl:'https://zh.moegirl.org.cn/手账',extract:url.includes('exintro=1')?'简介':'简介及词条的后续段落'}}
    return {url,status:200,headers:{},body:Buffer.from(JSON.stringify({query:{pages}}))}
  })
  vi.spyOn(client,'operation').mockImplementation(()=>({get,signal:new AbortController().signal,close:()=>{}} as unknown as ReturnType<PublicClient['operation']>))
  const reader=new Reader(client)
  const a=await reader.read({kind:'search',sources:['moegirl'],q:'手账'})
  const b=await reader.read({kind:'page',pageRef:a.pageRef,linkId:'L1',mode:'text'})
  expect(b.text).toBe('简介及词条的后续段落')
  expect(get.mock.calls.every(([url])=>new URL(url).pathname==='/api.php')).toBe(true)
})
