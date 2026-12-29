import {test, expect} from 'vitest'
import { Notes } from '../src/notes.ts'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'

test.each(['收藏','取消收藏'])('%s写入中途失败，曲目与附加信息一起回滚，随后可以重试',op=>{
  const dir=mkdtempSync(join(tmpdir(),'pocket-favorite-'))
  const file=join(dir,'notes.sqlite')
  const db=new Notes(file),sql=new DatabaseSync(file)
  const track={bvid:'ne:42',title:'晨雾',author:'小舟',duration:'3:21',artwork:'cover',restricted:true}
  const info=()=>db.shelf.read('favorite_info',{})
  const remove=op==='取消收藏'
  try{
    if(remove)db.favorite(track)
    const before=info()
    const target=remove?"pocket_settings WHEN NEW.k='favorite_info'":"favorites"
    sql.exec(`CREATE TRIGGER fail_write BEFORE INSERT ON ${target} BEGIN SELECT RAISE(ABORT,'模拟写入失败'); END`)
    expect(()=>db.favorite(track)).toThrow('模拟写入失败')
    expect(db.favorites()).toEqual(remove?[track]:[])
    expect(info()).toEqual(before)
    sql.exec('DROP TRIGGER fail_write')
    db.favorite(track)
    expect(db.favorites()).toEqual(remove?[]:[track])
    expect(info()).toEqual(remove?{}:{'ne:42':{artwork:'cover',restricted:true}})
  }finally{sql.close();db.close();rmSync(dir,{recursive:true})}
})

test('同一便签再次关联照片时替换旧关联，重复请求只算一次',()=>{
  const db=new Notes(':memory:')
  try{
    const {id}=db.mutate({op:'save',rev:0,requestId:'one',text:'第一张'},'photo-a')
    expect(db.photo(id!)).toBe('photo-a')
    const edit={op:'save',id,rev:1,requestId:'two',text:'第二张'}
    const saved=db.mutate(edit,'photo-b')
    expect(db.mutate(edit,'photo-b')).toEqual(saved)
    expect(db.photo(id!)).toBe('photo-b')
    expect(db.rev).toBe(2)
  }finally{db.close()}
})

test('真实数据库重开、双字和长词、标签、历史、预览归档、撤销与删除',()=>{
  const dir=mkdtempSync('.sandbox-note-')
  const file=join(dir,'notes.sqlite')
  let db=new Notes(file)
  try {
    const cmd={op:'save',rev:0,requestId:'one',text:'主人要复习高数积分',tags:['复习']}
    const saved=db.mutate(cmd)
    db.close(); db=new Notes(file)
    expect(db.mutate(cmd)).toEqual(saved)
    expect(()=>db.mutate({...cmd,text:'换掉'})).toThrow('请求编号')
    expect(()=>db.mutate({...cmd,requestId:'two'})).toThrow('版本')
    expect(db.list('高数')[0].tags).toEqual(['复习'])
    expect(db.list('主人')).toHaveLength(1)
    expect(db.list('高数积分')).toHaveLength(1)
    db.mutate({...cmd,id:1,rev:1,text:'主人复习高数微积分',requestId:'two'})
    expect(db.history(1)[0].text).toContain('高数积分')
    db.mutate({op:'save',rev:2,requestId:'pin',text:'出门买菜',pinned:true})
    expect(db.preview()).toEqual([{id:1,category:'学习'}])
    expect(db.list()).toHaveLength(2)
    db.mutate({op:'archive',rev:3,requestId:'confirm'})
    expect(db.list()).toHaveLength(1)
    expect(db.list('',true)[0].category).toBe('学习')
    db.mutate({op:'undo',rev:4,requestId:'undo'})
    expect(db.list()).toHaveLength(2)
    expect(db.export('md')).toContain('微积分')
    expect(JSON.parse(db.export('json'))).toHaveLength(2)
    db.mutate({op:'delete',id:1,rev:5,requestId:'del'})
    expect(db.list('主人')).toHaveLength(0)
  } finally {db.close();rmSync(dir,{recursive:true})}
})
