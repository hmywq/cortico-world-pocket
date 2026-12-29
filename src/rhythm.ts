import {z} from 'zod'
import type {PocketSession} from './session.ts'

const settings=z.strictObject({
  enabled:z.boolean().default(false),quiet:z.boolean().default(false),
  interval:z.int().min(15).max(360).default(60),idle:z.int().min(5).max(120).default(10),
  start:z.int().min(0).max(23).default(23),end:z.int().min(0).max(23).default(8),
  qq:z.boolean().default(true),cinema:z.boolean().default(true),video:z.boolean().default(false),reels:z.boolean().default(false)
}).refine(v=>v.qq||v.cinema||v.video||v.reels)
export function silent(hour:number,start:number,end:number){
  return start===end?false:start<end?hour>=start&&hour<end:hour>=start||hour<end
}

export class Rhythm {
  private timer?:NodeJS.Timeout
  private finish?:NodeJS.Timeout
  private lastUse=Date.now()
  private held=false
  private busy=false
  private config:z.output<typeof settings>
  constructor(private s:PocketSession){
    this.config=settings.parse(s.store.shelf.read('rhythm',{}))
    this.arm()
  }
  state(input?:unknown){
    if(input!==undefined){
      this.config=this.s.store.shelf.save('rhythm',settings.parse(input))
      this.touch();this.arm()
    }
    return {...this.config,last:this.s.store.shelf.read('last_visit',0)}
  }
  private arm(){
    clearInterval(this.timer)
    if(this.config.enabled&&!this.config.quiet)this.timer=setInterval(()=>this.tick(Date.now()),60000).unref()
  }
  touch(){clearTimeout(this.finish);this.lastUse=Date.now()}
  phase(busy:boolean){this.busy=busy;this.touch()}
  phone(held:boolean){
    if(this.held&&!held)this.touch()
    this.held=held
  }
  stop(){clearInterval(this.timer);clearTimeout(this.finish)}
  tick(now:number){
    const {s,config:c}=this
    if(!s.life||s.companion?.busy||s.arcade?.playing||!c.enabled||c.quiet||this.busy||this.held||s.ctx.cfg.hidePrivate||s.badge||s.qq.state())return
    if(s.phone.state().phase!=='rest'||s.phone.state().pinned||!['idle','sit','look','stand'].includes(s.phone.state().mode))return
    if(s.together.state().enabled||s.desktop?.webOpen||s.player.state()||s.music?.page().status==='playing')return
    const hour=(new Date(now).getUTCHours()+8)%24
    const last=s.store.shelf.read('last_visit',0)
    if(silent(hour,c.start,c.end)||now-this.lastUse<c.idle*60000||now-last<c.interval*60000)return
    const choices:string[]=[]
    if(c.qq&&s.apps.builtin('qq')&&!s.inbox.privacy)choices.push('qq')
    if(c.cinema&&s.apps.has('cinema'))choices.push('cinema')
    const videos=c.video&&s.apps.has('cinema')&&s.apps.has('browser')&&s.desktop?
      s.store.bookmarks.list().map(b=>b.url.match(/^https:\/\/www\.bilibili\.com\/video\/(BV[a-z0-9]{10})(?:\?p=(\d+))?$/i)).filter(m=>!!m):[]
    if(videos.length)choices.push('video')
    if(c.reels&&s.apps.has('cinema')&&s.desktop)choices.push('reels')
    if(!choices.length)return
    const i=s.store.shelf.read('visit_index',0)
    const target=choices[i%choices.length]
    s.store.shelf.save('last_visit',now);s.store.shelf.save('visit_index',i+1)
    if(target==='reels'){
      s.present('cinema','stroll')
      void s.cinema.reels.open({source:'local'},true).then(result=>{
        if((result as {empty?:boolean})?.empty&&s.lastDisplay?.action==='stroll')s.phone.close()
      }).catch(()=>{})
    }else if(target==='video'){
      const [,bvid,page]=videos[Math.floor(i/choices.length)%videos.length]
      // The native player starts muted. No frame sampling, model requests or background replies.
      s.present('cinema','stroll')
      void s.cinema.panel({op:'play',mode:'clean',bvid,page:Number(page||1)}).catch(()=>{})
    }else{
      if(target==='qq')s.inbox.focusUnread()
      s.present(target,'stroll')
    }
    const app=target==='video'||target==='reels'?'cinema':target
    this.finish=setTimeout(()=>{
      const phone=s.phone.state()
      if(phone.app===app&&!phone.pinned&&!s.together.state().enabled&&!s.qq.state())s.phone.close()
    },30000).unref()
    return target
  }
}
