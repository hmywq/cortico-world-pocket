import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {childEnv,executable,webviewHelp} from './desktop.ts'
import {createInterface} from 'node:readline'
import {z} from 'zod'
import {networkGuard,decodeShot} from './edge.ts'
import {playerUrl} from './bookmarks.ts'
import type {Desktop,FocusState} from './desktop.ts'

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
  state():Video|null
  listen?(sample:()=>void,toggle:(on:boolean)=>void,capture?:()=>Promise<unknown>):void
  mode?(enabled:boolean):void
  setQuiet?(quiet:boolean):void
  frame(signal:AbortSignal,auto?:boolean):Promise<Shot>
}

// Visible playback is a child of the existing phone. It never spawns a player process.
export class ShellPlayer implements Player {
  private video:Video|null=null
  constructor(private desktop:()=>Desktop|undefined,private signal:()=>AbortSignal){}
  state(){return this.video}
  async open(bvid:string,page:number){
    const host=this.desktop()
    if(!host)throw Error('请用沙盒小电视的内嵌播放器')
    this.video={bvid,page}
    try{await host.edge({kind:'go',url:playerUrl(bvid,page)},this.signal())}
    catch(e){this.video=null;host.leave();throw e}
  }
  async close(){if(this.video){this.video=null;this.desktop()?.leave()}}
  control(op:Command){
    const host=this.desktop()
    if(!host?.webOpen)throw Error('手机内尚未播放')
    if(op==='zoom')host.command('rotate')
    else host.send({type:'edge-control',ticket:op})
  }
  async frame(signal:AbortSignal,auto=false){
    const host=this.desktop()
    if(!host?.webOpen)throw Error('当前无画面')
    return decodeShot(await host.edge({kind:'frame',on:auto},signal),auto?120000:262144)
  }
}

export class MusicPlayer implements Player {
  private child?:ChildProcessWithoutNullStreams
  private video:Video|null=null
  private exited?:Promise<void>
  private changing=false
  private sample?:()=>void
  listen(sample:()=>void){this.sample=sample}
  constructor(private root:string,private closed:()=>void,private audio?:(id:string)=>string,private focus?:()=>FocusState|undefined){}
  setQuiet(quiet:boolean){
    if(this.child?.stdin.writable)this.child.stdin.write(quiet?'guard-mute\n':'guard-release\n')
  }
  state(){return this.video}
  async open(bvid:string,page:number){
    const bin=executable('PocketPlayer')
    if(process.platform!=='win32'||!existsSync(bin))throw Error('需安装带 Windows 播放组件的口袋手机')
    if(this.changing)throw Error('正在切换视频')
    this.changing=true
    try{
      await this.close()
      const profile=join(this.root,'pocket','music-view')
      mkdirSync(profile,{recursive:true})
      const env=childEnv()
      const target=bvid.startsWith('local:')?this.audio?.(bvid.slice(6)):bvid
      if(!target)throw Error('找不到本地音乐')
      const guard=await networkGuard()
      const focus=this.focus?.()
      const mode=focus?.quiet?'quiet':focus?.enabled===false||focus?.reason==='manual'?'manual':'auto'
      const child=this.child=spawn(bin,[target,String(page),profile,guard.server,'music',mode],{env,stdio:'pipe',windowsHide:true,shell:false})
      // Windows creating the process does not mean WebView2 could initialise.
      let ready!:(ok:boolean)=>void
      const started=new Promise<boolean>(resolve=>{ready=resolve})
      child.once('error',()=>ready(false))
      this.video={bvid,page,pid:child.pid}
      child.stdin.on('error',()=>{})
      child.stderr.resume()
      createInterface({input:child.stdout}).on('line',line=>{
        if(this.child!==child||!this.video||line.length>2048)return
        try{
          const message=JSON.parse(line)
          if(message.ready===true){ready(true);return}
          if(message.error==='webview'){ready(false);return}
          const r=report.safeParse(message)
          if(r.success){this.video.media=r.data;this.sample?.()}
        }catch{ /* Invalid diagnostics are never shown or returned to the model. */ }
      })
      this.exited=new Promise(resolve=>{
        child.once('close',()=>{
          ready(false)
          void guard.close()
          if(this.child===child){this.child=undefined;this.video=null;if(!this.changing)this.closed()}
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
  async frame():Promise<Shot>{throw Error('听歌模式没有画面')}
  control(op:Command){
    if(!this.child?.stdin.writable)throw Error('尚未播放音乐')
    this.child.stdin.write(op+'\n')
  }
  async close(){
    if(this.child?.stdin.writable)this.child.stdin.end('close\n')
    if(!this.exited)return
    const exited=this.exited
    let timeout:NodeJS.Timeout|undefined
    try{
      await Promise.race([exited,new Promise<never>((_,fail)=>{
        timeout=setTimeout(()=>fail(Error('音频组件仍在退出')),5000)
      })])
    }finally{clearTimeout(timeout)}
  }
}
