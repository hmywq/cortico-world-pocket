import {expect,it,onTestFinished} from 'vitest'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import type {WorldHost} from 'cortico/core/types.ts'
import definition,{PocketWorld} from '../src/index.ts'
import {Interests} from '../src/interests.ts'
import {Native} from '../src/native.ts'
import {Notes} from '../src/notes.ts'

function phone(preset?:'xingli'|'sushifish'){
  const dir=resolve(mkdtempSync('.sandbox-preset-'))
  const w=new PocketWorld({botDir:dir,dataDir:dir,cfg:{enabled:true,consoleUrl:'',preset}})
  const start=()=>w.start({} as WorldHost)
  onTestFinished(async()=>{await w.stop();rmSync(dir,{recursive:true,force:true})})
  return {dir,w,start}
}
const sea={mode:'light',wall:'sushifish',style:'sushifish'}
it('苏轼鱼新机、独立换肤、重启、重置与改名',async()=>{
  const {w,start}=phone('sushifish')
  await start()
  expect(await w.panel('theme')).toEqual(sea)
  expect(await w.panel('state')).toMatchObject({name:'鲸海 Pro',preset:'sushifish'})
  expect(await w.panel('theme',{style:'xingli'})).toEqual({...sea,style:'xingli'})
  await w.panel('theme',{mode:'dark',wall:'dust'})
  await w.panel('act',{op:'rename',name:'晚潮'})
  await w.stop();await start()
  expect(await w.panel('theme')).toEqual({mode:'dark',wall:'dust',style:'xingli'})
  await expect(w.panel('theme',{style:'other'})).rejects.toThrow()
  await expect(w.panel('theme',{reset:true,wall:'dust'})).rejects.toThrow()
  expect(await w.panel('theme',{reset:true})).toEqual(sea)
  expect(await w.panel('state')).toMatchObject({name:'晚潮',rev:0})
})
it('旧外观表补列不丢自定义图片、夜间模式和已改名的型号',async()=>{
  const {dir,w,start}=phone('sushifish')
  mkdirSync(join(dir,'pocket'))
  const file=join(dir,'pocket','notes.sqlite'),db=new DatabaseSync(file)
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  db.exec("CREATE TABLE appearance(singleton INTEGER PRIMARY KEY,mode TEXT,wall TEXT,image TEXT);"+
    "CREATE TABLE handset(singleton INTEGER PRIMARY KEY,name TEXT);INSERT INTO handset VALUES(1,'旧手机')")
  db.prepare("INSERT INTO appearance VALUES(1,'dark','custom',?)").run(image)
  db.close()
  await start()
  expect(await w.panel('theme')).toEqual({mode:'dark',wall:'custom',style:'sushifish',image})
  await w.panel('theme',{style:'xingli'})
  await w.stop();await start()
  expect(await w.panel('theme')).toEqual({mode:'dark',wall:'custom',style:'xingli',image})
  expect(await w.panel('state')).toMatchObject({name:'旧手机'})
  expect(await w.panel('theme',{reset:true})).toEqual(sea)
})
it('默认预设为星璃，旧调用保持返回格式，显式切换后可恢复',async()=>{
  const {w,start}=phone()
  expect(definition.defaults()).toMatchObject({preset:'xingli'})
  expect(w.webUi().config?.[0].schema.properties?.['worlds.pocket.preset']).toMatchObject({default:'xingli',enum:['xingli','sushifish']})
  await start()
  expect(await w.panel('state')).toMatchObject({name:'口袋手机',preset:'xingli'})
  expect(await w.panel('theme')).toEqual({mode:'light',wall:'xingli'})
  expect(await w.panel('theme',{wall:'sushifish',style:'sushifish'})).toEqual(sea)
  await w.panel('theme',{reset:true})
  expect(await w.panel('theme')).toEqual({mode:'light',wall:'xingli'})
})

it('鲸海兴趣只从实际片名学习，保留星璃原有分类和隐私开关',()=>{
  const db=new Notes(':memory:','sushifish')
  try{
    const labels=['狼人杀','桌游','海洋','鲸鱼','读书','探店','电影','悬疑']
    const fish=new Interests(db.shelf,()=>false,db.preset)
    expect(fish.panel({op:'list'}).items).toEqual([])
    for(const label of labels)fish.video('今日'+label+'分享')
    expect(fish.panel({op:'list'}).items.map(i=>i.label).sort()).toEqual(labels.sort())
    const hidden=new Interests(db.shelf,()=>true,db.preset)
    hidden.video('鲸鱼')
    expect(hidden.panel({op:'list'})).toEqual({items:[],hidden:true})
    const star=new Interests(db.shelf,()=>false,'xingli')
    expect(star.panel({op:'list'}).items.every(i=>i.score===1)).toBe(true)
    star.video('狼人杀游戏')
    expect(star.preferred('video')).toBe('游戏')
    fish.video('狼人杀游戏')
    expect(fish.preferred('video')).toBe('狼人杀')
  }finally{db.close()}
})

it('副位从本机控制台读取双宠舞台端口，离线、单人、收起和非法端口不入局',async()=>{
  const origin='http://127.0.0.1:17788',signal=new AbortController().signal
  const status={connected:true,role:'guest',stagePort:18420,solo:false,portalStowed:false,pairedHost:{port:18420}}
  const seen:string[]=[]
  const native=new Native(origin,'.',async(url,opts)=>{
    seen.push(opts.method+' '+url)
    return Response.json(url.endsWith('/api/worlds')?{worlds:[{id:'duo-stage',status:'active'}]}:status)
  })
  expect(await native.stage(signal)).toEqual({role:'guest',stagePort:18420})
  expect(seen).toEqual(['GET '+origin+'/api/worlds','POST '+origin+'/api/webui/providers/world:duo-stage/panels/stage/status'])
  const initial={...status}
  for(const change of [{connected:false},{solo:true},{portalStowed:true},{stagePort:0},{stagePort:65536}]){
    Object.assign(status,initial,change)
    expect(await native.stage(signal)).toBeUndefined()
  }
})
