import {randomUUID} from 'node:crypto'
import {existsSync,readdirSync,lstatSync,realpathSync,renameSync,writeFileSync,unlinkSync} from 'node:fs'
import {join,resolve} from 'node:path'

// The figure origin is sandboxed. Publish only to our own companion marker, never to the source figure.
export class Gesture {
  private id=''
  private app=''
  private timer?:NodeJS.Timeout
  private device?:{name:string,style:string,mode:string}
  configure(name:string,style:string,mode:string){
    this.device={name,style,mode}
    if(this.app)this.publish()
  }
  constructor(private dataDir:string){}
  sync(app:string,held:boolean){
    if(!held&&!this.app)return
    if(held&&app===this.app)return
    clearInterval(this.timer)
    this.timer=undefined
    this.app=held?app:''
    this.id=randomUUID()
    this.publish()
    if(held)this.timer=setInterval(()=>this.publish(),6000).unref()
  }
  private publish(){
    const device=this.app&&this.device&&(this.device.name!=='口袋手机'||this.device.style!=='xingli'||this.device.mode!=='light')
      ?this.device:undefined
    const payload=JSON.stringify({id:this.id,app:this.app,until:this.app?Date.now()+15000:0,device})
    const base=resolve(this.dataDir,'figures')
    let packs:string[]
    try{
      if(realpathSync.native(base)!==base)return
      packs=readdirSync(base,{withFileTypes:true}).filter(d=>d.isDirectory()&&/^[a-z0-9][a-z0-9-]{0,24}-pocket$/.test(d.name)).map(d=>d.name)
    }catch{return}
    for(const pack of packs){
      const dir=resolve(base,pack)
      const target=join(dir,'pocket-state.json')
      const tmp=target+'.'+randomUUID()
      try{
        if(!existsSync(target)||realpathSync.native(dir)!==dir||!lstatSync(target).isFile())continue
        if(!['gemini-pet-pocket','xingli-pocket','coo-pocket','kitten-pocket','whale-pocket'].includes(pack)){
          const entry=join(dir,'pocket-entry.js')
          if(!existsSync(entry)||!lstatSync(entry).isFile())continue
        }
        writeFileSync(tmp,payload,{flag:'wx'})
        renameSync(tmp,target)
      }catch{
        try{unlinkSync(tmp)}catch{}
      }
    }
  }
}
