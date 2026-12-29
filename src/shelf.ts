import type {DatabaseSync} from 'node:sqlite'
import {z} from 'zod'
import {readImage} from './album.ts'
import {publicLink} from './edge.ts'

const key=z.string().regex(/^[a-z][a-z0-9_-]{0,23}$/)
const title=z.string().trim().min(1).max(16).regex(/^[^\p{C}]+$/u)
const art=z.string().max(64000).refine(s=>{try{readImage(s);return true}catch{return false}})
const ids=z.array(key).max(96).refine(a=>a.length===new Set(a).size)
const layout=z.strictObject({
  order:ids.default([]),hidden:ids.default([]),dock:z.array(key.nullable()).length(4)
    .refine(a=>a.filter(Boolean).length===new Set(a.filter(Boolean)).size).default(['qq','cinema','browser','about']),
  names:z.record(key,title).default({}),icons:z.record(key,art).default({}),
  blur:z.int().min(0).max(18).default(0),shade:z.int().min(0).max(85).default(18),
  opacity:z.int().min(10).max(100).default(82),glass:z.int().min(10).max(100).default(54)
})
const webApp=z.strictObject({name:title,url:z.string().max(2048).transform(publicLink),
  icon:z.enum(['globe-2','heart','compass','image','gamepad-2','smile','sparkles']).default('globe-2'),image:art.optional()})
export type WebApp=z.output<typeof webApp>&{id:string}

// Additive tables. App installation never deletes notes, favourites, or per-app state.
export class Shelf {
  constructor(private db:DatabaseSync){
    db.exec('CREATE TABLE IF NOT EXISTS pocket_settings(k TEXT PRIMARY KEY,v TEXT NOT NULL)')
  }
  read<T>(key:string,initial:T):T{
    const row=this.db.prepare('SELECT v FROM pocket_settings WHERE k=?').get(key)
    return row?JSON.parse(String(row.v)):initial
  }
  save<T>(key:string,value:T):T{
    this.db.prepare('INSERT OR REPLACE INTO pocket_settings VALUES(?,?)').run(key,JSON.stringify(value))
    return value
  }
  layout(input?:unknown){
    if(input===undefined)return layout.parse(this.read('layout',{}))
    const data=layout.parse(input)
    if(JSON.stringify(data).length>3200000)throw Error('图标总量过大，请换用小图')
    return this.save('layout',data)
  }
  custom(){return this.read<WebApp[]>('webapps',[])}

  add(input:unknown){
    const apps=this.custom()
    if(apps.length>=40)throw Error('自定义应用已满')
    const entry={id:'web_'+crypto.randomUUID().slice(0,12),...webApp.parse(input)}
    const {image,...metadata}=entry
    this.db.exec('BEGIN IMMEDIATE')
    try{
      this.save('webapps',[...apps,metadata])
      if(image){
        const skin=this.layout()
        skin.icons[entry.id]=image
        this.layout(skin)
      }
      this.db.exec('COMMIT')
      return metadata
    }catch(error){this.db.exec('ROLLBACK');throw error}
  }
}
