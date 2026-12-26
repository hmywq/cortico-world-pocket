import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import {once} from 'node:events'
import {readFile,writeFile,rename,mkdir,stat,rm} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {extname,join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {PocketWorld} from '../src/index.ts'
import {alarmPath,memoryPath,type Alarm} from '../src/native.ts'
import type {WorldHost} from 'cortico/core/types.ts'

const root=fileURLToPath(new URL('../',import.meta.url))
const local=join(root,'.sandbox',process.argv.includes('--smoke')?'smoke-'+randomUUID():'lab')
const base=resolve(process.env.POCKET_FIGURE??'D:/Xingli-Coopanion/data/home/companion/data/figures/xingli')
const kit=resolve(process.env.POCKET_KIT??'D:/Xingli-Coopanion/resources/app/node_modules/cortico-world-desktop-pet/web/kit')
const smoke=process.argv.includes('--smoke')
let port=smoke?0:Number(process.env.POCKET_PORT??43127)
let origin=''
const cookie=randomUUID()
const file=join(local,'alarms.json')
await mkdir(local,{recursive:true})
const journal:Record<string,string>={
  '陪伴手记.md':'星期六，晴。\n\n主人复习高等数学，我在窗边把积分公式记进了口袋手机。\n\n这是独立沙盒的示例，和正式记忆完全隔离。',
  '计划/本周.md':'周一整理错题，周六重温定积分。\n\n只读示例，不会写入桌宠。'
}
let alarmState:{next:number,alarms:Alarm[]}
try {alarmState=JSON.parse(await readFile(file,'utf8'))}
catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;alarmState={next:1,alarms:[]}}
async function persist(state:typeof alarmState){
  await writeFile(file+'.tmp',JSON.stringify(state),{encoding:'utf8',flush:true})
  await rename(file+'.tmp',file)
  alarmState=state
}
function json(res:ServerResponse,data:unknown,status=200){
  res.writeHead(status,{'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))
}
async function readArgs(req:IncomingMessage) {
  let body=''
  req.setEncoding('utf8')
  for await(const part of req){body+=part;if(body.length>32768)throw Error('内容太长')}
  const value=JSON.parse(body||'{}')
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('请求无效')
  return value as Record<string,unknown>
}
// The fake native panel is internal to the lab. It has the same HTTP paths and data shape.
const mock=createServer(async(req,res)=>{
  try{
    if(req.headers.host!==new URL(mockUrl).host)return json(res,{},403)
    if(req.method==='GET'&&req.url===alarmPath)return json(res,{timezone:'Asia/Shanghai',alarms:alarmState.alarms.slice().sort((a,b)=>a.at-b.at)})
    if(req.method==='POST'&&req.url===memoryPath+'tree')return json(res,{nodes:Object.keys(journal).map(path=>({type:'file',path}))})
    if(req.method==='POST'&&req.url===memoryPath+'read'){
      const path=String(((await readArgs(req)).args as string[])[0])
      if(Object.hasOwn(journal,path))return json(res,{path,content:journal[path],revision:'demo-1'})
    }
    json(res,{},404)
  }catch{json(res,{},400)}
})
mock.listen(0,'127.0.0.1');await once(mock,'listening')
const mockUrl='http://127.0.0.1:'+(mock.address() as {port:number}).port
const world=new PocketWorld({dataDir:local,botDir:local,cfg:{enabled:true,consoleUrl:mockUrl}})
await world.start({} as WorldHost)
const clients=new Set<ServerResponse>()
const unsubscribe=world.subscribe(e=>{
  for(const res of clients)if(!res.writableEnded && !res.destroyed)res.write('data: '+JSON.stringify(e)+'\n\n')
})
const phase=(running:string[])=>world.onRunPhase({state:running.length?'tools':'idle',enteredAt:new Date().toISOString(),running})
let busy=false
async function demoAlarm(a:Record<string,unknown>){
  if(busy)throw Error('正在写入闹钟')
  const at=String(a.at??'08:00'),note=String(a.note??'复习高等数学').trim().slice(0,64)
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)||!note)throw Error('请输入时间和提醒内容')
  busy=true;phase(['alarm_set'])
  try{
    const d=new Date()
    d.setHours(Number(at.slice(0,2)),Number(at.slice(3)),0,0)
    if(d.getTime()<=Date.now())d.setDate(d.getDate()+1)
    const row={id:'a'+alarmState.next,at:+d,note,setAt:Date.now(),daily:false}
    await persist({next:alarmState.next+1,alarms:[...alarmState.alarms,row]})
  }finally{busy=false;phase([])}
  return world.panel('read',{kind:'alarms'})
}
const fixed:Record<string,string>={
  '/':'sandbox/index.html','/app.js':'sandbox/app.js','/lab.css':'sandbox/lab.css','/stage.js':'sandbox/stage.js',
  '/shape.js':'sandbox/shape.js','/pocket-prop.js':'integrations/figure-shared/pocket-prop.js',
  '/companion.js':'integrations/figure-shared/companion.js','/gemini.js':'integrations/figure-shared/gemini.js','/icons.js':'node_modules/lucide/dist/umd/lucide.min.js',
  '/panel.js':'dist/panel.js','/style.svg':'sandbox/style.svg','/phone.js':'web/phone.js',
  '/panel-test.js':'sandbox/panel-test.js','/panel-test':'sandbox/panel-test.html',
  '/figure-test':'sandbox/figure-test.html','/figure-test.js':'sandbox/figure-test.js',
  '/integrations/figure-shared/pocket-prop.js':'integrations/figure-shared/pocket-prop.js'
}
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'}
const lab=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
  const path=(req.url??'').split('?')[0]
  try{
    const frameAsset=req.method==='GET'&&/^\/(?:web|packs)\//.test(path)
    if(req.headers.host!=='127.0.0.1:'+port||req.headers.origin&&req.headers.origin!==origin&&!(frameAsset&&req.headers.origin==='null'))return json(res,{},403)
    if(frameAsset&&req.headers.origin==='null')res.setHeader('access-control-allow-origin','null')
    if(path.startsWith('/api/')){
      if(!req.headers.cookie?.split('; ').includes('pocket='+cookie))return json(res,{},403)
      if(path==='/api/events'&&req.method==='GET'){
        res.writeHead(200,{'content-type':'text/event-stream','connection':'keep-alive'})
        clients.add(res);res.on('close',()=>clients.delete(res));res.on('error',()=>clients.delete(res))
        res.write('data: '+JSON.stringify({type:'phone',state:world.phone.state()})+'\n\n')
        return
      }
      if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return json(res,{},403)
      const a=await readArgs(req)
      switch(path){
        case '/api/demo-alarm':return json(res,await demoAlarm(a))
        case '/api/demo-write':phase(['append_file']);phase([]);return json(res,{ok:true})
        case '/api/pose':{
          if(!['idle','walk','drag','hidden','air'].includes(String(a.mode)))throw Error('姿态无效')
          world.phone.pose(String(a.mode));return json(res,world.phone.state())
        }
        default:return json(res,await world.panel(path.slice(5),a))
      }
    }
    if(req.method!=='GET')return json(res,{},405)
    let asset=Object.hasOwn(fixed,path)?join(root,fixed[path]):''
    if(/^\/web\/(?:figure-frame\.js|kit\/(?:body|rig)\.js|i18n(?:\/(?:zh|en))?\.js)$/.test(path))asset=join(kit,'..',path.slice(5))
    if(/^\/frame\/(xingli|kitten)-pocket$/.test(path)){
      asset=join(kit,'..','figure-frame.html')
      res.setHeader('Content-Security-Policy',"sandbox allow-scripts;default-src 'none';script-src "+origin+";img-src "+origin+" data: blob:;style-src 'unsafe-inline';connect-src "+origin+"/packs/"+path.slice(7)+"/;frame-ancestors "+origin)
    }
    if(/^\/packs\/(xingli|kitten)-pocket\/(?:figure\.json|model\.json|(?:pocket-entry|pocket-prop|companion|gemini|figure|face)\.js|(?:tex|feat)\/[\w-]+\.png)$/.test(path)){
      asset=join(root,'.sandbox',path.slice(7))
      res.setHeader('Content-Security-Policy',"sandbox allow-scripts;default-src 'none'")
    }
    if(/^\/kit\/(body|rig)\.js$/.test(path))asset=join(kit,path.slice(5))
    if(/^\/xingli\/(figure\.js|model\.json|thumb\.png|(?:tex|feat)\/[\w-]+\.png)$/.test(path))asset=join(base,path.slice(8))
    if(path==='/assets-ready'){
      const files=await Promise.all([join(kit,'body.js'),join(kit,'rig.js'),join(base,'model.json'),join(base,'figure.js')].map(f=>stat(f).catch(()=>null)))
      return json(res,{ready:files.every(f=>f?.isFile())})
    }
    if(!asset)return json(res,{error:'查无此页'},404)
    const data=await readFile(asset)
    if(path==='/'||path==='/panel-test')res.setHeader('Set-Cookie','pocket='+cookie+'; HttpOnly; SameSite=Strict; Path=/')
    res.writeHead(200,{'content-type':mime[extname(asset)]});res.end(data)
  }catch(e){
    const msg=e instanceof Error?e.message:'请求未完成'
    json(res,{error:/ENOENT|[A-Z]:\\|SQLITE/.test(msg)?'资源不可用':msg.slice(0,160)},400)
  }
})
let closing=false
async function stop(){
  if(closing)return
  closing=true
  process.stdin.pause()
  unsubscribe()
  for(const client of clients)client.end()
  clients.clear()
  const done=[once(lab,'close'),once(mock,'close')]
  lab.close();mock.close()
  await world.stop()
  lab.closeAllConnections();mock.closeAllConnections()
  await Promise.all(done)
  console.log('沙盒已退出，手机与两个监听均已关闭')
}
process.once('SIGINT',stop);process.once('SIGTERM',stop)
lab.listen(port,'127.0.0.1')
await once(lab,'listening')
port=(lab.address() as {port:number}).port
origin='http://127.0.0.1:'+port
console.log('星璃的口袋手机 · '+origin+' · 输入 q 回车退出')
if(!smoke&&process.stdin.isTTY){
  process.stdin.setEncoding('utf8')
  process.stdin.on('data',s=>{if(String(s).trim().toLowerCase()==='q')void stop()})
}
if(smoke){
  try{
    const home=await fetch(origin)
    assert.equal(home.status,200)
    const headers={cookie:home.headers.get('set-cookie')!.split(';')[0],origin,'content-type':'application/json'}
    const events=await fetch(origin+'/api/events',{headers})
    assert.equal(events.status,200)
    const call=async (key:string,body:Record<string,unknown>={})=>{
      const r=await fetch(origin+'/api/'+key,{method:'POST',headers,body:JSON.stringify(body)})
      assert.equal(r.status,200)
      return await r.json()
    }
    assert.equal((await call('state')).rev,0)
    assert.equal((await call('demo-alarm')).data.items[0].verified,true)
    assert.equal((await call('memory')).items.length,2)
    assert.equal((await call('act',{op:'save',text:'高数',rev:0,requestId:'check'})).failed,false)
    assert.equal((await call('notes',{q:'高数'})).items.length,1)
    assert.equal((await fetch(origin+'/api/state',{method:'POST'})).status,403)
    console.log('页面、推送、状态、闹钟、记忆、保存与检索 200，未授权请求 403')
  }finally{
    await stop()
    await rm(local,{recursive:true})
  }
}
