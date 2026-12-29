import {afterAll,beforeAll,expect,it,vi} from 'vitest'
import {EventEmitter} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import {Readable} from 'node:stream'
import {Library} from '../src/library.ts'
import {MediaServer} from '../src/media-server.ts'
import {Shelf} from '../src/shelf.ts'

const request=vi.hoisted(()=>vi.fn())
vi.mock('node:https',()=>({request}))
vi.mock('node:dns/promises',()=>({lookup:async()=>[{address:'93.184.216.34',family:4}]}))

const db=new DatabaseSync(':memory:')
const server=new MediaServer(new Library('.',new Shelf(db)))
beforeAll(async()=>{await server.start()})
afterAll(()=>{server.close();db.close()})

function playlist(data:string){
 request.mockImplementationOnce((_url,_options,respond)=>{
   const body=Object.assign(Readable.from([Buffer.from(data)]),{statusCode:200,headers:{}})
   return Object.assign(new EventEmitter(),{setTimeout(){},end(){respond(body)}})
 })
 return fetch(server.remote('https://a.example/hls/index.m3u8'))
}

it('HLS 去掉开头的 BOM，保留缩进标签并改写分片与初始化地址',async()=>{
 const res=await playlist('\uFEFF#EXTM3U\r\n  #EXT-X-MAP:URI="init.mp4"\r\n  #EXTINF:4,\r\n \t\r\n  part.ts  ')
 expect(res.status).toBe(200)
 expect((await res.text()).split('\n')).toEqual([
   '#EXTM3U','#EXT-X-MAP:URI="'+server.remote('https://a.example/hls/init.mp4')+'"','#EXTINF:4,','',
   server.remote('https://a.example/hls/part.ts')
 ])
 expect((await playlist('\uFEFFinvalid')).status).toBe(404)
})

it('HLS 仅在独立 METHOD 属性明确为 NONE 时放行，忽略大小写',async()=>{
 const res=await playlist('#EXTM3U\n  #EXT-X-KEY:METHOD=NONE\n#EXT-X-SESSION-KEY:method=none')
 expect(res.status).toBe(200)
 expect(await res.text()).toBe('#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXT-X-SESSION-KEY:method=none')
})

it.each([
 '  #EXT-X-KEY:METHOD=AES-128',
 '#EXT-X-KEY:METHOD=AES-128,URI="https://a.example/METHOD=NONE"',
 '#EXT-X-SESSION-KEY:URI="a,METHOD=NONE,b"',
 '#EXT-X-KEY:OTHER-METHOD=NONE',
 '#EXT-X-KEY:METHOD=NONE2',
 '#EXT-X-KEY:METHOD=NONE,METHOD=AES-128'
])('HLS 拒绝加密或含糊的声明 %s',async tag=>{
 expect((await playlist('#EXTM3U\n'+tag+'\npart.ts')).status).toBe(404)
})
