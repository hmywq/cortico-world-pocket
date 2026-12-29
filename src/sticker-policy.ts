import {z} from 'zod'
import type {Shelf} from './shelf.ts'

export const moods=['开心','难过','生气','害羞','惊讶','整活','哭哭','困惑','尴尬','喜欢','嫌弃','害怕','兴奋','困倦','无奈','感谢','无语']
const keys='happy sad angry shy surprised troll cry confused embarrassed love disgust fear excitement tired sigh thank dumb'.split(' ')
const aliases:Record<string,string>={'伤心':'难过','疑惑':'困惑','可爱':'喜欢','傲娇':'害羞','得意':'开心','撒娇':'喜欢','吃瓜':'整活','摸鱼':'困倦'}
export function category(name:string){
  return moods[keys.indexOf(name)]??(Object.hasOwn(aliases,name)?aliases[name]:name)
}
const settings=z.strictObject({mode:z.enum(['free','prob','off']).default('free'),chance:z.int().min(0).max(100).default(25),
  cooldown:z.int().min(10).max(3600).default(45)})

export class StickerPolicy {
  constructor(private shelf:Shelf){}
  state(input?:unknown){
    const config=settings.parse(input??this.shelf.read('sticker_policy',{}))
    if(input!==undefined)this.shelf.save('sticker_policy',config)
    const until=this.shelf.read('sticker_last',0)+config.cooldown*1000
    return {...config,remaining:Math.max(0,Math.ceil((until-Date.now())/1000))}
  }
  allow(automatic:boolean){
    const {mode,chance,remaining}=this.state()
    if(remaining)return '发图冷却中，还需 '+remaining+' 秒'
    if(automatic&&(mode==='off'||(mode==='prob'&&Math.random()*100>=chance)))return '本次不发图，用文字就好'
    return ''
  }
  observed(){this.shelf.save('sticker_last',Date.now())}
  reserve(automatic:boolean){
    const reason=this.allow(automatic)
    if(reason)throw Error(reason)
    const old=this.shelf.read('sticker_last',0),at=this.shelf.save('sticker_last',Date.now())
    return ()=>{if(this.shelf.read<number>('sticker_last',0)===at)this.shelf.save('sticker_last',old)}
  }
}
