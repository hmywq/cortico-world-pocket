import {test, expect,vi} from 'vitest'
import {Reader,receipt} from '../src/reader.ts'
import {estimateTokens} from '../src/surf/snapshots.ts'
import {PublicClient} from '../src/surf/network.ts'
const reader=new Reader()
test.each(['auto','visual','screenshot','image'])('入口拒绝 %s',async mode=>{
  await expect(reader.read({kind:'page',url:'https://example.org',mode})).rejects.toThrow('纯文字')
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
test('正文、超长回执与二进制拒绝',async()=>{
  const client=new PublicClient()
  const op=client.operation({requestTimeoutMs:1000,maxDownloadBytes:10000})
  vi.spyOn(client,'operation').mockReturnValue(op)
  const r=new Reader(client)
  vi.spyOn(op,'get').mockResolvedValueOnce({url:'https://example.org',headers:{'content-type':'text/html'},status:200,body:Buffer.from('<article><p>口袋手机纯文字</p><script>danger</script></article>')})
    .mockResolvedValueOnce({url:'https://example.org',headers:{'content-type':'image/png'},status:200,body:Buffer.from('image')})
  const args={kind:'page',url:'https://example.org'}
  const p=await r.read(args)
  expect(p.text).toContain('口袋手机');expect(p.text).not.toContain('danger')
  await expect(r.read(args)).rejects.toThrow('纯文字')
  for(const cap of [200,800]){
    const m=receipt({ok:true,text:'星璃🌟'.repeat(4000)},cap)
    expect(estimateTokens(m)).toBeLessThanOrEqual(cap)
    expect(JSON.parse(m).more).toBe(true)
  }
})
