import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import {request as https} from 'node:https'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {pipeline} from 'node:stream/promises'
import {publicAddresses} from './surf/network.ts'
import {publicLink} from './edge.ts'
import type {Library} from './library.ts'

const denied=()=>Error('暂时无法播放此片源')
// Fetch §2.9. Windows can allocate dynamic ports below 10081.
const blockedPorts=new Set([1719,1720,1723,2049,3659,4045,4190,5060,5061,6000,6566,6665,6666,6667,6668,6669,6679,6697,10080])
const redirect=new Set([301,302,303,307,308])
function checkKey(line:string){
  // Quoted values can contain commas and text that looks like another attribute.
  const attrs=line.slice(line.indexOf(':')+1).replace(/"[^"]*"/g,'_')
  const methods=attrs.split(',').filter(a=>/^\s*METHOD\s*=/i.test(a))
  if(attrs.includes('"')||methods.length!==1||!/^METHOD=NONE$/i.test(methods[0].trim()))throw denied()
}
// No ambient credentials or browser headers. Pin DNS for each hop, including HLS children.
async function read(url:URL,signal:AbortSignal,range?:string,hops=0):Promise<{url:URL,body:IncomingMessage}>{
  if(hops>4)throw denied()
  const addresses=await publicAddresses(url,signal)
  const body=await new Promise<IncomingMessage>((resolve,reject)=>{
    const req=https(url,{agent:false,signal,
      headers:range?{range}:{},...{autoSelectFamily:true},
      lookup:(_name,_opts,cb)=>cb(null,addresses)},resolve)
    req.once('error',reject);req.setTimeout(20000,()=>req.destroy(denied()));req.end()
  })
  if(redirect.has(body.statusCode??0)&&body.headers.location){
    body.destroy()
    return read(new URL(publicLink(new URL(body.headers.location,url).href)),signal,range,hops+1)
  }
  if(![200,206].includes(body.statusCode??0)){body.destroy();throw denied()}
  return {url,body}
}

export class MediaServer {
  private readonly prefix='/media/'+randomUUID()+'/'
  private readonly links=new Map<string,string>()
  private readonly routes=new Map<string,string>()
  private readonly localIds=new Map<string,string>()
  private readonly server=createServer((req,res)=>{
    this.serve(req,res).catch(()=>{if(res.headersSent)res.destroy();else res.writeHead(404).end()})
  })
  private origin=''
  constructor(private library:Library,private audio?:Library){}
  audioUpload(id:string){return this.origin+this.prefix+'audio-upload/'+id}
  audioUrl(id:string){
    if(!this.audio?.get(id))throw denied()
    return this.origin+this.prefix+'audio/'+id
  }
  async start(){
    for(let attempt=0;attempt<8;attempt++){
      this.server.listen(0,'127.0.0.1')
      await once(this.server,'listening')
      const port=(this.server.address() as {port:number}).port
      if(port>=1024&&!blockedPorts.has(port)){
        this.server.unref()
        this.origin='http://127.0.0.1:'+port
        return port
      }
      await new Promise<void>(resolve=>this.server.close(()=>resolve()))
    }
    throw Error('未分配到浏览器可用的本机媒体端口')
  }
  close(){this.clear();this.server.close();this.server.closeAllConnections()}
  clear(){this.routes.clear();this.links.clear();this.localIds.clear()}
  local(id:string){
    const route=randomUUID()
    if(this.library.get(id))this.localIds.set(route,id)
    return this.origin+this.prefix+'local/'+route
  }
  upload(id:string){return this.origin+this.prefix+'upload/'+id}
  remote(input:string){
    const url=publicLink(input)
    let id=this.routes.get(url)
    if(!id){
      if(this.links.size>=8192)throw denied()
      id=randomUUID()
      this.links.set(id,url);this.routes.set(url,id)
    }
    return this.origin+this.prefix+'source/'+id
  }
  private async serve(req:IncomingMessage,res:ServerResponse){
    const path=req.url??''
    if('http://'+req.headers.host!==this.origin||!path.startsWith(this.prefix))throw denied()
    const origin=req.headers.origin
    if(origin&&origin!==this.origin){
      if(!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin))throw denied()
      res.setHeader('Access-Control-Allow-Origin',origin)
      res.setHeader('Vary','Origin')
    }
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox")
    if(req.method==='OPTIONS'){
      res.writeHead(204,{'Access-Control-Allow-Headers':'Content-Type, Range','Access-Control-Allow-Methods':'GET, HEAD, POST'}).end()
      return
    }
    const m=/^(local|upload|source|audio-upload|audio)\/([0-9a-f-]{24,36})$/.exec(path.slice(this.prefix.length))
    if(!m)throw denied()
    if((m[1]==='upload'||m[1]==='audio-upload')&&req.method==='POST'){
      const bank=m[1]==='upload'?this.library:this.audio
      if(!bank)throw denied()
      const id=await bank.upload(m[2],req)
      res.writeHead(201,{'Content-Type':'application/json'}).end(JSON.stringify({id}))
      return
    }
    if(req.method!=='HEAD'&&req.method!=='GET'){res.writeHead(405).end();return}
    if(m[1]==='audio'&&this.audio)return this.audio.stream(m[2],req,res)
    if(m[1]==='local')return this.library.stream(this.localIds.get(m[2])??'',req,res)
    const address=this.links.get(m[2])
    if(!address||m[1]!=='source')throw denied()
    const stop=new AbortController()
    res.once('close',()=>stop.abort())
    const range=req.headers.range
    if(range&&!/^bytes=\d{0,16}-\d{0,16}$/.test(range))throw denied()
    const {body,url}=await read(new URL(address),stop.signal,range)
    const type=String(body.headers['content-type']??'').split(';')[0]
    if(/\.m3u8$/i.test(url.pathname)||/mpegurl/i.test(type)){
      let data=''
      body.setEncoding('utf8')
      for await(const chunk of body){
        data+=chunk
        if(data.length>1024*1024)throw denied()
      }
      data=data.replace(/^\uFEFF/,'')
      if(!data.startsWith('#EXTM3U')||!this.links.has(m[2]))throw denied()
      const child=(raw:string)=>this.remote(new URL(raw,url).href)
      const list=data.split(/\r?\n/).map(line=>{
        const trimmed=line.trim()
        if(!trimmed)return ''
        if(!trimmed.startsWith('#'))return child(trimmed)
        if(/^#EXT-X-(?:KEY|SESSION-KEY):/i.test(trimmed))checkKey(trimmed)
        return trimmed.replace(/URI="([^"]+)"/g,(_,ref)=>'URI="'+child(ref)+'"')
      }).join('\n')
      res.writeHead(200,{'Content-Type':'application/vnd.apple.mpegurl'}).end(list)
      return
    }
    for(const k of ['accept-ranges','content-range','content-length']){
      const v=body.headers[k]
      if(v)res.setHeader(k,v)
    }
    res.setHeader('Content-Type',/^(video|audio)\/[\w.+-]+$/.test(type)?type:'application/octet-stream')
    res.writeHead(body.statusCode!)
    if(req.method==='HEAD'){body.destroy();res.end();return}
    await pipeline(body,res)
  }
}
