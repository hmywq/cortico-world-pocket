import {randomUUID} from 'node:crypto'
import {existsSync,lstatSync,realpathSync,renameSync,writeFileSync,unlinkSync} from 'node:fs'
import {join,resolve} from 'node:path'

// The figure origin is sandboxed. Publish only to our own companion marker, never to the source figure.
export class Gesture {
  private id=''
  private app=''
  private timer?:NodeJS.Timeout
  constructor(private dataDir:string){}
  sync(app:string,held:boolean,owned:boolean){
    if(!held&&!this.app)return
    if(held&&app===this.app&&!!this.timer===owned)return
    clearInterval(this.timer)
    this.timer=undefined
    this.app=held?app:''
    this.id=randomUUID()
    this.publish()
    if(held&&owned)this.timer=setInterval(()=>this.publish(),6000).unref()
  }
  private publish(){
    const payload=JSON.stringify({id:this.id,app:this.app,until:this.app?Date.now()+15000:0})
    for(const pack of ['gemini-pet','xingli','coo','kitten','whale']){
      const dir=resolve(this.dataDir,'figures',pack+'-pocket')
      const target=join(dir,'pocket-state.json')
      const tmp=target+'.'+randomUUID()
      try{
        if(!existsSync(target)||realpathSync.native(dir)!==dir||!lstatSync(target).isFile())continue
        writeFileSync(tmp,payload,{flag:'wx'})
        renameSync(tmp,target)
      }catch{
        try{unlinkSync(tmp)}catch{}
      }
    }
  }
}
