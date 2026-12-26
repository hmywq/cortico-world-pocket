import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process'
import {createInterface} from 'node:readline'
import {existsSync,mkdirSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {z} from 'zod'

export const executable=(name:string)=>{
  const file=fileURLToPath(new URL('../player/'+name+'.exe',import.meta.url))
  return existsSync(file)?file:fileURLToPath(new URL('../dist/player/'+name+'.exe',import.meta.url))
}
export const childEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>
  /^(SystemRoot|windir|LOCALAPPDATA|APPDATA|USERPROFILE|TEMP|TMP|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|SystemDrive|COMSPEC|PATH)$/i.test(key)))

export function deployment(bot:string){
  try{
    const cfg=JSON.parse(readFileSync(join(bot,'config.json'),'utf8'))
    const x=cfg.worlds?.['desktop-pet']?.petX,port=cfg.web?.port
    return {pet:Number.isFinite(x)&&x>=0&&x<=1?x:.8,port:Number.isSafeInteger(port)&&port>0&&port<65536?port:17788}
  }catch{return {pet:.8,port:17788}}
}
const bounds=z.object({x:z.number().int(),y:z.number().int(),w:z.number().int(),h:z.number().int(),
  folded:z.boolean(),scale:z.number().int(),browser:z.number().int()})
export type Bounds=z.infer<typeof bounds>
type Args=Record<string,unknown>
const rpc=z.object({id:z.number().int(),method:z.enum(['state','notes','history','preview','organize','export','memory','memory-excerpts','memory-prepare','memory-cancel','memory-confirm','app-page','app-action','read','act','pin','preview-app','alarms','video','touch']),arg:z.record(z.string(),z.unknown())})

export class Desktop {
  private child?:ChildProcessWithoutNullStreams
  private exiting?:Promise<void>
  private ready=false
  private wanted=false
  private position?:Bounds
  constructor(private bot:string,private root:string,private invoke:(method:string,arg:Args)=>Promise<unknown>,
              private dismiss:()=>void,private place:(pos:Bounds)=>void,private activity:()=>void){}
  state(){return this.child?{pid:this.child.pid,ready:this.ready,...this.position}:null}
  send(event:Args){
    if(this.ready&&this.child?.stdin.writable&&!this.exiting)this.child.stdin.write(JSON.stringify(event)+'\n')
  }
  command(op:'scale'|'fold'|'unfold'){
    if(this.child?.stdin.writable&&!this.exiting)this.child.stdin.write(op+'\n')
  }
  open(){
    this.wanted=true
    if(this.child||this.exiting)return
    const bin=executable('PocketPhone')
    if(process.platform!=='win32'||!existsSync(bin))return
    const storage=join(this.root,'pocket','phone')
    mkdirSync(storage,{recursive:true})
    const child=this.child=spawn(bin,[storage,String(deployment(this.bot).pet)],{env:childEnv(),shell:false,stdio:'pipe'})
    child.stdin.on('error',()=>{})
    child.stderr.resume()
    child.once('error',()=>{this.wanted=false})
    createInterface({input:child.stdout}).on('line',line=>{
      if(child!==this.child||this.exiting||line.length>7000000)return
      let event
      try{event=JSON.parse(line)}catch{return}
      if(event?.type==='bounds'){
        const b=bounds.safeParse(event)
        if(b.success){this.position=b.data;this.place(b.data)}
      }else if(event?.type==='dismiss'){this.wanted=false;this.dismiss()}
      else if(event?.type==='touch')this.activity()
      else if(event?.type==='ready')this.ready=true
      else{
        const request=rpc.safeParse(event)
        if(!request.success)return
        const {id,method,arg}=request.data
        this.ready=true
        if(method!=='state')this.activity()
        this.invoke(method,arg).then(value=>{
          if(child===this.child)this.send({id,value})
        },()=>{if(child===this.child)this.send({id,error:method==='memory-confirm'?'未核实写入结果，请重读文件后核对':'操作未完成，请检查内容与状态'})})
      }
    })
    child.once('close',()=>{
      const again=this.wanted&&!!this.exiting
      this.child=undefined;this.position=undefined;this.ready=false;this.exiting=undefined
      if(again)this.open()
    })
  }
  async close(){
    this.wanted=false
    if(this.exiting)return this.exiting
    const child=this.child
    if(!child)return
    this.exiting=new Promise<void>(resolve=>child.once('close',()=>resolve()))
    if(child.stdin.writable)child.stdin.end('close\n')
    return this.exiting
  }
}
