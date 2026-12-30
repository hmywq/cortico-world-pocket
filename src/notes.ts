import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {z} from 'zod'
import type {Track} from './music.ts'
import {Footprint} from './footprint.ts'
import {theme,type Preset} from './album.ts'
import {Shelf} from './shelf.ts'
import {Bookmarks} from './bookmarks.ts'

const base={rev:z.number().int().nonnegative(),requestId:z.string().min(1).max(100)}
const id=z.number().int().positive()
const write=z.discriminatedUnion('op',[
  z.strictObject({...base,op:z.literal('save'), id:id.optional(), text:z.string().trim().min(1).max(6000),
    category:z.string().trim().min(1).max(24).optional(), tags:z.array(z.string().trim().min(1).max(20)).max(10).optional(), pinned:z.boolean().optional()}),
  z.strictObject({...base,op:z.literal('delete'),id}),
  z.strictObject({...base,op:z.literal('archive')}),
  z.strictObject({...base,op:z.literal('undo')})
])
type Row={id:number,text:string,category:string,tags:string,pinned:number,archived:number,updated:number}
const decode=(r:Row)=>({...r,tags:JSON.parse(r.tags) as string[],pinned:!!r.pinned,archived:!!r.archived})
const category=(s:string)=> /高数|学习|复习|考试|单词|研究生|积分/.test(s)?'学习':/记得|明天|提醒|待办|计划/.test(s)?'计划':/视频|游戏|动画|灵感/.test(s)?'灵感':'日常'
type Receipt={rev:number,changed:number,id?:number}

export class Notes {
  private db:DatabaseSync
  readonly shelf:Shelf
  readonly footprint:Footprint
  readonly bookmarks:Bookmarks
  constructor(file:string,readonly preset?:Preset) {
    this.db=new DatabaseSync(file)
    this.shelf=new Shelf(this.db)
    this.footprint=new Footprint(this.db)
    this.bookmarks=new Bookmarks(this.db)
    this.db.exec(`PRAGMA busy_timeout=2000;
      CREATE TABLE IF NOT EXISTS favorites(bvid TEXT PRIMARY KEY,title TEXT,author TEXT,duration TEXT);
      CREATE TABLE IF NOT EXISTS appearance(singleton INTEGER PRIMARY KEY CHECK(singleton=1),mode TEXT,wall TEXT,image TEXT,style TEXT);
      CREATE TABLE IF NOT EXISTS photo_notes(note INTEGER PRIMARY KEY,photo TEXT);
      CREATE TABLE IF NOT EXISTS handset(singleton INTEGER PRIMARY KEY CHECK(singleton=1), name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sticker_edits(hash TEXT PRIMARY KEY, fields TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY AUTOINCREMENT,text TEXT NOT NULL,category TEXT NOT NULL,
        tags TEXT NOT NULL,pinned INTEGER NOT NULL,archived INTEGER NOT NULL DEFAULT 0,updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS history(id INTEGER,rev INTEGER,previous TEXT, PRIMARY KEY(id,rev));
      CREATE TABLE IF NOT EXISTS receipts(rev INTEGER PRIMARY KEY,key TEXT UNIQUE,hash TEXT,result TEXT);
      CREATE TABLE IF NOT EXISTS archive(id INTEGER PRIMARY KEY,category TEXT);
      CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(body,tokenize='trigram');
      CREATE TRIGGER IF NOT EXISTS note_insert AFTER INSERT ON notes BEGIN
        INSERT INTO search(rowid,body) VALUES(new.id,new.text||' '||new.category||' '||new.tags); END;
      CREATE TRIGGER IF NOT EXISTS note_update AFTER UPDATE ON notes BEGIN
        UPDATE search SET body=new.text||' '||new.category||' '||new.tags WHERE rowid=new.id; END;
      CREATE TRIGGER IF NOT EXISTS note_delete AFTER DELETE ON notes BEGIN
        DELETE FROM search WHERE rowid=old.id; END;`)
    if(!this.db.prepare('PRAGMA table_info(appearance)').all().some(c=>c.name==='style'))
      this.db.exec('ALTER TABLE appearance ADD COLUMN style TEXT')
  }
  favorites(){
    const extra=this.shelf.read<Record<string,Partial<Track>>>('favorite_info',{})
    return (this.db.prepare('SELECT * FROM favorites ORDER BY rowid DESC').all() as unknown as Track[]).map(t=>({...extra[t.bvid],...t}))
  }
  favorite(t:Track){
    this.db.exec('BEGIN IMMEDIATE')
    try{
      const extra=this.shelf.read<Record<string,Partial<Track>>>('favorite_info',{})
      if(this.db.prepare('DELETE FROM favorites WHERE bvid=?').run(t.bvid).changes){
        if(extra[t.bvid]){delete extra[t.bvid];this.shelf.save('favorite_info',extra)}
      }else{
        if(Number(this.db.prepare('SELECT count(*) n FROM favorites').get()!.n)>=100)throw Error('歌单已满，请先移除一首')
        if(t.bvid.startsWith('ne:'))this.shelf.save('favorite_info',{...extra,[t.bvid]:{artwork:t.artwork,restricted:t.restricted}})
        this.db.prepare('INSERT INTO favorites VALUES(?,?,?,?)').run(t.bvid,t.title,t.author,t.duration)
      }
      this.db.exec('COMMIT')
    }catch(e){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw e}
  }
  theme(input:unknown={}){return theme(this.db,input,this.preset)}
  photo(note:number){return this.db.prepare('SELECT photo FROM photo_notes WHERE note=?').get(note)?.photo}
  get badgeStyle(){
    const row=this.db.prepare('SELECT mode,style FROM appearance WHERE singleton=1').get()
    return {style:(row?.style??this.preset)==='sushifish'?'sushifish':'xingli',mode:row?.mode==='dark'?'dark':'light'}
  }
  get name(){return String(this.db.prepare('SELECT name FROM handset WHERE singleton=1').get()?.name??(this.preset==='sushifish'?'鲸海 Pro':'口袋手机'))}
  // Save only fields explicitly edited on the handset. qq-final can flush a
  // stale in-memory index later, including on shutdown.
  stickerEdits(){
    const rows=this.db.prepare('SELECT hash,fields FROM sticker_edits').all() as {hash:string,fields:string}[]
    return new Map(rows.map(r=>[r.hash,JSON.parse(r.fields) as Record<string,{was:string,now:string}>]))
  }
  saveStickerEdits(hashes:string[],edits:ReadonlyMap<string,object>){
    const save=this.db.prepare('INSERT OR REPLACE INTO sticker_edits VALUES(?,?)')
    const drop=this.db.prepare('DELETE FROM sticker_edits WHERE hash=?')
    this.db.exec('BEGIN IMMEDIATE')
    try{
      for(const id of hashes){
        const fields=edits.get(id)
        if(fields)save.run(id,JSON.stringify(fields))
        else drop.run(id)
      }
      this.db.exec('COMMIT')
    }catch(e){this.db.exec('ROLLBACK');throw e}
  }
  rename(name:unknown){
    const value=z.string().trim().min(1).max(32).regex(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u).safeParse(name)
    if(!value.success)throw Error('名称需 1～32 个字符，请去掉控制符')
    this.db.prepare('INSERT OR REPLACE INTO handset VALUES(1,?)').run(value.data)
    return this.name
  }
  get rev(){return Number(this.db.prepare('SELECT coalesce(max(rev),0) n FROM receipts').get()!.n)}
  get canUndo(){return !!this.db.prepare('SELECT 1 FROM archive LIMIT 1').get()}
  list(query='',archived=false,offset=0,limit=50){
    const q=query.trim().slice(0,120)
    const long=[...q].length>=3
    const filter=long?'rowid IN (SELECT rowid FROM search WHERE body MATCH ?)':'instr(lower(text||\' \'||category||\' \'||tags),lower(?))>0'
    const rows=this.db.prepare('SELECT * FROM notes WHERE archived=? AND '+filter+' ORDER BY pinned DESC,updated DESC,id DESC LIMIT ? OFFSET ?')
      .all(+archived,long?'"'+q.replaceAll('"','""')+'"':q,limit,offset)
    return (rows as Row[]).map(decode)
  }
  private find(id:number) {
    const row=this.db.prepare('SELECT * FROM notes WHERE id=?').get(id)
    if(!row)throw Error('没有这条便签')
    return row as Row
  }
  get(id:number){return decode(this.find(id))}
  history(id:number){
    return this.db.prepare('SELECT previous FROM history WHERE id=? ORDER BY rev DESC').all(id)
      .map(r=>decode(JSON.parse(String(r.previous))))
  }
  preview(){
    return (this.db.prepare('SELECT * FROM notes WHERE pinned=0 AND archived=0 ORDER BY id').all() as Row[])
      .map(n=>({id:n.id,category:n.category==='未分类'?category(n.text+' '+n.tags):n.category}))
  }
  export(format:'json'|'md'){
    const all=(this.db.prepare('SELECT * FROM notes ORDER BY updated DESC,id DESC').all() as Row[]).map(decode)
    if(format==='json')return JSON.stringify(all,null,2)
    return all.map(n=>'## '+new Date(n.updated).toISOString()+' · '+n.category+(n.pinned?' · 置顶':'')+(n.archived?' · 已归档':'')+'\n\n'+n.text+'\n\n'+n.tags.map(t=>'#'+t).join(' ')).join('\n\n')
  }
  mutate(input:unknown,photo?:string):Receipt {
    const parsed=write.safeParse(input)
    if(!parsed.success)throw Error('请检查便签内容、请求编号和版本')
    const cmd=parsed.data
    const hash=createHash('sha256').update(JSON.stringify(cmd)).digest('hex')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const prior=this.db.prepare('SELECT * FROM receipts WHERE key=?').get(cmd.requestId)
      if(prior) {
        if(prior.hash!==hash)throw Error('请求编号已用于另一项操作')
        this.db.exec('COMMIT')
        return JSON.parse(String(prior.result))
      }
      if(cmd.rev!==this.rev)throw Error('版本已变化，请刷新后再操作')
      const rev=cmd.rev+1
      const result:Receipt={rev,changed:1}
      const saveVersion=(row:Row)=>this.db.prepare('INSERT INTO history VALUES(?,?,?)').run(row.id,rev,JSON.stringify(row))
      if(cmd.op==='save') {
        const old=cmd.id?this.find(cmd.id):undefined
        if(old)saveVersion(old)
        const fields=[cmd.text,cmd.category??old?.category??'未分类',cmd.tags?JSON.stringify([...new Set(cmd.tags)]):old?.tags??'[]',
          Number(cmd.pinned??old?.pinned??0),Date.now()]
        if(old){
          this.db.prepare('UPDATE notes SET text=?,category=?,tags=?,pinned=?,updated=? WHERE id=?').run(...fields,old.id)
          this.db.prepare('DELETE FROM archive WHERE id=?').run(old.id)
          result.id=old.id
        } else result.id=Number(this.db.prepare('INSERT INTO notes(text,category,tags,pinned,updated) VALUES(?,?,?,?,?)').run(...fields).lastInsertRowid)
      } else if(cmd.op==='delete') {
        saveVersion(this.find(cmd.id))
        this.db.prepare('DELETE FROM photo_notes WHERE note=?').run(cmd.id)
        this.db.prepare('DELETE FROM notes WHERE id=?').run(cmd.id)
        this.db.prepare('DELETE FROM archive WHERE id=?').run(cmd.id)
      } else if(cmd.op==='archive') {
        const plan=this.preview()
        if(!plan.length)throw Error('没有可整理的便签')
        this.db.exec('DELETE FROM archive;INSERT INTO archive SELECT id,category FROM notes WHERE pinned=0 AND archived=0')
        const archive=this.db.prepare('UPDATE notes SET category=?,archived=1 WHERE id=?')
        for(const item of plan)archive.run(item.category,item.id)
        result.changed=plan.length
      } else {
        if(!this.canUndo)throw Error('没有可撤销的整理')
        result.changed=Number(this.db.prepare('UPDATE notes SET archived=0,category=(SELECT category FROM archive WHERE archive.id=notes.id) WHERE id IN (SELECT id FROM archive)').run().changes)
        this.db.exec('DELETE FROM archive')
      }
      if(photo&&result.id)this.db.prepare('INSERT OR REPLACE INTO photo_notes VALUES(?,?)').run(result.id,photo)
      this.db.prepare('INSERT INTO receipts VALUES(?,?,?,?)').run(rev,cmd.requestId,hash,JSON.stringify(result))
      this.db.exec('COMMIT')
      return result
    } catch(err) {this.db.exec('ROLLBACK'); throw err}
  }
  close(){this.db.close()}
}
