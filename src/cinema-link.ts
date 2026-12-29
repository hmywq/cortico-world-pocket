import {createServer,connect,type Server,type Socket} from 'node:net'
import {randomBytes,randomUUID,createHmac,timingSafeEqual} from 'node:crypto'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {lstatSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs'
import {z} from 'zod'

export const nickname=z.string().trim().min(1).max(16).regex(/^[\p{L}\p{N} ·_-]+$/u)
  .refine(s=>!/\d{5}|(?:token|secret|cookie|password|bearer|sk-|ghp_)/i.test(s))
export const episode=z.strictObject({bvid:z.string().regex(/^BV[A-Za-z0-9]{10}$/),page:z.int().min(1).max(10000).default(1)})
export const playlist=z.array(episode).min(1).max(20)
const session=z.uuid(),version=z.int().positive(),sequence=z.int().min(0).max(19)
const seconds=z.number().min(0).max(604800)
const packet=z.discriminatedUnion('type',[
  episode.extend({type:z.literal('state'),session,version,sequence,seconds,paused:z.boolean()}),
  z.strictObject({type:z.literal('request'),session,version,op:z.enum(['pause','resume','prev','next','seek']),seconds:seconds.optional()})
])
export type Packet=z.output<typeof packet>
const host='127.0.0.1'
const proof=z.string().regex(/^[a-f0-9]{64}$/)
const hello=z.strictObject({session,challenge:z.uuid()})
const answer=z.strictObject({nonce:z.uuid(),name:nickname,proof})
const welcome=z.strictObject({name:nickname,proof})
const digest=(key:string,...fields:string[])=>createHmac('sha256',key).update(JSON.stringify(fields)).digest('hex')
const match=(a:string,b:string)=>timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'))
const invalid=()=>Error('配对未完成，请核对两台手机上的一次性配对码')
const codePattern=/^([1-9]\d{3,4})-([a-f0-9]{12}|[a-f0-9]{32})$/
const descriptor=(port:number)=>join(tmpdir(),'pocket-cinema-'+z.int().min(1).max(65535).parse(port)+'.join')
function readOffer(path:string){
  const info=lstatSync(path)
  if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size>64||Date.now()-info.mtimeMs>120000)throw invalid()
  return readFileSync(path,'utf8')
}
function lines(socket:Socket,onMessage:(arg:unknown)=>void){
  let buffer=''
  socket.setEncoding('utf8').setNoDelay().setTimeout(5500,()=>socket.destroy())
  socket.on('error',()=>socket.destroy()).on('data',chunk=>{
    buffer+=chunk
    if(buffer.length>4096)return socket.destroy()
    let i
    while((i=buffer.indexOf('\n'))!==-1){
      const raw=buffer.slice(0,i);buffer=buffer.slice(i+1)
      if(!raw)continue
      try{onMessage(JSON.parse(raw))}catch{socket.destroy();return}
    }
  })
}
function write(s:Socket,data:unknown){
  if(!s.writable||s.writableLength>8192){s.destroy();return}
  s.write(JSON.stringify(data)+'\n')
}

// One ephemeral loopback listener. Never transmit a join code, stage credentials or media URLs.
export class CinemaLink {
  private server?:Server
  private pending=new Set<Socket>()
  private socket?:Socket
  private clock?:NodeJS.Timeout
  private beat?:NodeJS.Timeout
  private offer?:{path:string,code:string}
  private attempts=0
  id=''
  partner=''
  isHost=false
  get connected(){return !!this.socket}
  constructor(private ready:()=>void,private receive:(p:Packet)=>void,private disconnected:()=>void){}
  private accept(s:Socket,peer:string){
    this.socket=s;this.partner=peer
    this.pending.delete(s);this.finishOffer()
    this.beat=setInterval(()=>{if(s.writable)s.write('\n')},2400).unref()
    s.once('close',()=>{if(this.socket===s){this.close();this.disconnected()}})
    this.ready()
  }
  private track(s:Socket){
    this.pending.add(s);s.once('close',()=>this.pending.delete(s))
  }
  private consume(raw:unknown){
    const msg=packet.parse(raw)
    if(msg.session!==this.id||this.isHost!==(msg.type==='request'))throw invalid()
    this.receive(msg)
  }
  send(msg:Packet){if(this.socket)write(this.socket,packet.parse(msg))}
  async listen(name:string,stagePort?:number){
    this.close()
    name=nickname.parse(name);this.isHost=true;this.id=randomUUID();this.attempts=0
    const key=randomBytes(stagePort?16:6).toString('hex')
    const server=this.server=createServer(s=>{
      if(this.server!==server||s.remoteAddress!==host||++this.attempts>6){s.destroy();return}
      this.track(s)
      const challenge=randomUUID()
      lines(s,raw=>{
        if(this.socket===s)return this.consume(raw)
        if(this.server!==server||this.socket)throw invalid()
        const r=answer.parse(raw),parts=[this.id,challenge,r.nonce,r.name]
        if(!match(r.proof,digest(key,'guest',...parts)))throw invalid()
        write(s,{name,proof:digest(key,'host',...parts,name)})
        this.accept(s,r.name)
      })
      write(s,{session:this.id,challenge})
    })
    server.listen(0,host)
    await once(server,'listening')
    server.on('error',()=>{if(this.server===server){this.close();this.disconnected()}})
    if(this.server!==server)throw invalid()
    const code=(server.address() as {port:number}).port+'-'+key
    if(stagePort){
      const path=descriptor(stagePort)
      // A stale offer may be replaced only in this user's temporary directory.
      try{writeFileSync(path,code,{flag:'wx',mode:0o600})}
      catch{
        const previous=lstatSync(path)
        if(!previous.isFile()||previous.isSymbolicLink()||previous.nlink!==1||previous.size>64||Date.now()-previous.mtimeMs<=120000||
           !codePattern.test(readFileSync(path,'utf8')))throw invalid()
        unlinkSync(path);writeFileSync(path,code,{flag:'wx',mode:0o600})
      }
      this.offer={path,code}
    }
    this.clock=setTimeout(()=>{if(this.server===server){this.close();this.disconnected()}},120000).unref()
    return stagePort?undefined:code
  }
  async join(name:string,code:string,stagePort?:number){
    this.close()
    name=nickname.parse(name)
    const m=codePattern.exec(stagePort?readOffer(descriptor(stagePort)):code.trim().toLowerCase())
    if(!m||+m[1]<1024||+m[1]>65535)throw invalid()
    const key=m[2],nonce=randomUUID()
    return new Promise<void>((resolve,reject)=>{
      const s=connect({host,port:+m[1]})
      this.track(s)
      const timeout=setTimeout(()=>s.destroy(),5500).unref()
      s.once('close',()=>{clearTimeout(timeout);reject(invalid())})
      let challenge=''
      lines(s,raw=>{
        if(this.socket===s)return this.consume(raw)
        if(!this.pending.has(s))throw invalid()
        if(!challenge){
          const h=hello.parse(raw)
          this.id=h.session;challenge=h.challenge
          write(s,{nonce,name,proof:digest(key,'guest',this.id,challenge,nonce,name)})
        }else{
          const r=welcome.parse(raw)
          if(!match(r.proof,digest(key,'host',this.id,challenge,nonce,name,r.name)))throw invalid()
          clearTimeout(timeout);this.accept(s,r.name);resolve()
        }
      })
    })
  }
  private finishOffer(){
    clearTimeout(this.clock)
    this.server?.close();this.server=undefined
    for(const s of this.pending)s.destroy()
    this.pending.clear()
    if(this.offer){
      const {path,code}=this.offer
      try{
        const info=lstatSync(path)
        if(info.isFile()&&!info.isSymbolicLink()&&info.size===code.length&&readFileSync(path,'utf8')===code)unlinkSync(path)
      }catch{}
      this.offer=undefined
    }
  }
  close(){
    this.finishOffer();clearInterval(this.beat)
    this.socket?.destroy();this.socket=undefined;this.partner='';this.id='';this.isHost=false
  }
}
