import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {existsSync,mkdirSync,mkdtempSync} from 'node:fs'
import {rm} from 'node:fs/promises'
import {dirname,resolve} from 'node:path'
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
const report=z.union([sample,z.object({error:z.enum(['navigation','runtime','no-media','webview','source'])})])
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
  private generation=0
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
      const generation=this.generation
      const target=bvid.startsWith('local:')?this.audio?.(bvid.slice(6)):bvid
      if(!target)throw Error('找不到本地音乐')
      const start=(isolated:boolean)=>this.launch(bin,bvid,page,target,generation,isolated)
      // Only a disconnected controller can retry, before any source has been opened.
      if(await start(false)&&generation===this.generation)await start(true)
    }finally{this.changing=false}
  }
  private async launch(bin:string,bvid:string,page:number,target:string,generation:number,isolated:boolean){
      const env=childEnv()
      const guard=await networkGuard()
      if(generation!==this.generation){await guard.close();throw Error('已停止播放')}
      const focus=this.focus?.()
      const mode=focus?.quiet?'quiet':focus?.enabled===false||focus?.reason==='manual'?'manual':'auto'
      let scratch:string|undefined
      const release=async()=>{
        await guard.close()
        if(scratch)await rm(scratch,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
      }
      let child:ChildProcessWithoutNullStreams
      try{
        if(isolated)scratch=mkdtempSync(resolve(dirname(bin),'.music-view-'))
        const profile=scratch?resolve(scratch,'view'):resolve(this.root,'pocket','music-view')
        mkdirSync(profile,{recursive:true})
        child=this.child=spawn(bin,[target,String(page),profile,guard.server,'music',mode],{env,stdio:'pipe',windowsHide:true,shell:false})
      }catch(e){await release();throw e}
      // Windows creating the process does not mean WebView2 could initialise.
      let ready!:(ok:boolean)=>void,detail='',disconnected=false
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
          if(message.error==='webview'){
            disconnected=message.stage==='controller'&&['80010108','8000FFFF'].includes(message.code)
            const labels=new Map([['environment','运行环境'],['controller','控件'],['settings','设置'],['script','初始化脚本'],['navigation','页面']])
            if(labels.has(message.stage)&&/^[A-F0-9]{8}$/.test(message.code))
              detail='（'+labels.get(message.stage)+' '+message.code+'）'
            ready(false);return
          }
          const r=report.safeParse(message)
          if(r.success){this.video.media=r.data;this.sample?.()}
        }catch{ /* Invalid diagnostics are never shown or returned to the model. */ }
      })
      this.exited=new Promise(resolve=>{
        child.once('close',()=>{
          ready(false)
          if(this.child===child){this.child=undefined;this.video=null;if(!this.changing)this.closed()}
          void release().then(resolve)
        })
      })
      const timer=setTimeout(()=>ready(false),15000)
      try{
        if(!await started||this.child!==child){
          await this.shutdown()
          if(disconnected&&!isolated)return true
          throw Error(webviewHelp+detail)
        }
      }finally{clearTimeout(timer)}
      return false
  }
  async frame():Promise<Shot>{throw Error('听歌模式没有画面')}
  control(op:Command){
    if(!this.child?.stdin.writable)throw Error('尚未播放音乐')
    this.child.stdin.write(op+'\n')
  }
  async close(){
    this.generation++
    await this.shutdown()
  }
  private async shutdown(){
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
