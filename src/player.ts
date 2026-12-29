import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {childEnv,executable,webviewHelp,type Bounds} from './desktop.ts'
import {createInterface} from 'node:readline'
import {z} from 'zod'
import {networkGuard} from './edge.ts'
import {randomUUID} from 'node:crypto'

export const play=z.strictObject({op:z.literal('play'),bvid:z.string().regex(/^BV[A-Za-z0-9]{10}$/),page:z.number().int().min(1).max(10000).default(1)})
export const command=z.enum(['play','pause','mute','sound','zoom'])
type Command=z.infer<typeof command>
const sample=z.object({duration:z.number().nonnegative(),title:z.string().max(160),seconds:z.number().finite(),width:z.number().int(),height:z.number().int(),frames:z.number().int(),
  audio:z.boolean(),volume:z.number(),muted:z.boolean(),paused:z.boolean(),compact:z.boolean(),ended:z.boolean(),browser:z.number().int()})
const report=z.union([sample,z.object({error:z.enum(['navigation','runtime','no-media','webview'])})])
export type Video={bvid:string,page:number,pid?:number,media?:z.infer<typeof report>}
export type Shot={jpeg:Buffer,seconds:number,source:'player'|'video'}
export interface Player {
  open(bvid:string,page:number):Promise<void>
  close():Promise<void>
  control(op:Command):void
  dock?(position:Bounds):void
  state():Video|null
  listen?(sample:()=>void,toggle:(on:boolean)=>void,capture?:()=>Promise<unknown>):void
  mode?(enabled:boolean):void
  frame(signal:AbortSignal,auto?:boolean):Promise<Shot>
}

export class VideoWindow implements Player {
  private child?:ChildProcessWithoutNullStreams
  private video:Video|null=null
  private exited?:Promise<void>
  private changing=false
  private position?:Bounds
  private sample?:()=>void
  private toggle?:(enabled:boolean)=>void
  private capture?:()=>Promise<unknown>
  listen(sample:()=>void,toggle:(enabled:boolean)=>void,capture?:()=>Promise<unknown>){this.sample=sample;this.toggle=toggle;this.capture=capture}
  mode(enabled:boolean){if(this.child?.stdin.writable)this.child.stdin.write((enabled?'active':'quiet')+'\n')}
  dock(position:Bounds){
    this.position=position
    if(this.child?.stdin.writable)this.child.stdin.write('dock:'+position.x+','+position.w+'\n')
  }
  private reply?:(raw?:string)=>void
  constructor(private root:string,private closed:()=>void,private music=false){}
  state(){return this.video}
  async open(bvid:string,page:number){
    const bin=executable('PocketPlayer')
    if(process.platform!=='win32'||!existsSync(bin))throw Error('需安装带 Windows 播放组件的口袋手机')
    if(this.changing)throw Error('正在切换视频')
    this.changing=true
    try{
      await this.close()
      const profile=join(this.root,'pocket',this.music?'music-view':'webview')
      mkdirSync(profile,{recursive:true})
      const env=childEnv()
      const guard=await networkGuard()
      const child=this.child=spawn(bin,[bvid,String(page),profile,guard.server,...this.music?['music']:[]],{env,stdio:'pipe',shell:false})
      // Windows creating the process does not mean WebView2 could initialise.
      let ready!:(ok:boolean)=>void
      const started=new Promise<boolean>(resolve=>{ready=resolve})
      child.once('error',()=>ready(false))
      this.video={bvid,page,pid:child.pid}
      child.stdin.on('error',()=>{})
      if(this.position)this.dock(this.position)
      child.stderr.resume()
      createInterface({input:child.stdout}).on('line',line=>{
        if(this.child!==child||!this.video||line.length>380000)return
        if(line.includes('"request":')){this.reply?.(line);return}
        if(line.length>2048)return
        try{
          const message=JSON.parse(line)
          if(message.ready===true){ready(true);return}
          if(message.error==='webview'){ready(false);return}
          const r=report.safeParse(message)
          if(r.success){this.video.media=r.data;this.sample?.()}
          else {
            const result=message
            if(typeof result.cowatch==='boolean')this.toggle?.(result.cowatch)
            if(result.capture===true&&this.capture){
              const finish=(msg:string)=>{if(child.stdin.writable)child.stdin.write(msg+'\n')}
              void this.capture().then(()=>finish('saved'),()=>finish('missed'))
            }
          }
        }catch{ /* Invalid diagnostics are never shown or returned to the model. */ }
      })
      this.exited=new Promise(resolve=>{
        child.once('close',()=>{
          ready(false)
          void guard.close()
          if(this.child===child){this.reply?.();this.child=undefined;this.video=null;if(!this.changing)this.closed()}
          resolve()
        })
      })
      const timer=setTimeout(()=>ready(false),15000)
      try{
        if(!await started||this.child!==child){
          await this.close()
          throw Error(webviewHelp)
        }
      }finally{clearTimeout(timer)}
    }finally{this.changing=false}
  }
  async frame(signal:AbortSignal,auto=false):Promise<Shot>{
    signal.throwIfAborted()
    const child=this.child
    if(!child?.stdin.writable||this.reply)throw Error('播放尚未就绪或正在读帧')
    const id=randomUUID()
    return new Promise<Shot>((ok,bad)=>{
      const stop=()=>this.reply?.()
      const timer=setTimeout(stop,3500)
      signal.addEventListener('abort',stop,{once:true})
      this.reply=raw=>{
        try{
          const f=JSON.parse(raw??'null')
          if(f&&f.request!==id)return
          if(!f||!Number.isFinite(f.seconds)||f.seconds<0||!['player','video'].includes(f.source)||typeof f.jpeg!=='string')throw Error()
          const jpeg=Buffer.from(f.jpeg,'base64')
          if(jpeg.length<256||jpeg.length>(auto?120000:262144)||jpeg[0]!==255||jpeg[1]!==216)throw Error()
          ok({seconds:f.seconds,jpeg,source:f.source})
        }catch{bad(Error('当前视频帧不可读，请等待画面就绪'))}
        clearTimeout(timer);signal.removeEventListener('abort',stop);this.reply=undefined
      }
      child.stdin.write((auto?'sample:':'watch:')+id+'\n')
    })
  }
  control(op:Command){
    if(!this.child?.stdin.writable)throw Error('播放窗没有打开')
    this.child.stdin.write(op+'\n')
  }
  async close(){
    if(this.child?.stdin.writable)this.child.stdin.end('close\n')
    if(!this.exited)return
    const exited=this.exited
    let timeout:NodeJS.Timeout|undefined
    try{
      await Promise.race([exited,new Promise<never>((_,fail)=>{
        timeout=setTimeout(()=>fail(Error('播放窗仍在退出，请关闭窗口')),5000)
      })])
    }finally{clearTimeout(timeout)}
  }
}
