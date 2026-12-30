import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import {once} from 'node:events'
import {readFile,writeFile,rename,mkdir,stat,rm} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {extname,join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {workspace} from './workspace.ts'
import {wallpaperUrls} from '../scripts/wallpapers.mjs'
import {PocketWorld} from '../src/index.ts'
import {alarmPath,memoryPath,type Alarm} from '../src/native.ts'
import type {WorldHost} from 'cortico/core/types.ts'

const root=fileURLToPath(new URL('../',import.meta.url))
const source=process.env.POCKET_CORMINI
const preview=process.argv.includes('--preview')
const fish=process.argv.includes('--sushifish')
const isolated=fish||preview||process.argv.includes('--smoke')||!!source||process.argv.includes('--desktop')
const local=join(root,'.sandbox',isolated?'lab-'+randomUUID():'lab')
const base=preview?join(local,'no-figure'):resolve(process.env.POCKET_FIGURE??'.sandbox/xingli-pocket')
const kit=resolve(process.env.POCKET_KIT??'.sandbox/kit')
const smoke=process.argv.includes('--smoke')
let port=smoke?0:Number(process.env.POCKET_PORT??43127)
let origin=''
const cookie=randomUUID()
const file=join(local,'alarms.json')
await mkdir(local,{recursive:true})
if(preview){
  const hash='9'.repeat(64)
  const row={hash,file:'sticker-'+hash.slice(0,16)+'.png',emotion:'开心',label:'月光',tag:'星星',summary:'晚安'}
  await mkdir(join(local,'emoji'))
  await writeFile(join(local,'emoji',row.file),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRfsAAAAASUVORK5CYII=','base64'))
  await writeFile(join(local,'sticker-index.json'),JSON.stringify({[hash]:row}))
}
const invoke=await workspace(local,source)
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
  for await(const part of req){body+=part;if(body.length>8500000)throw Error('内容太长')}
  const value=JSON.parse(body||'{}')
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('请求无效')
  return value as Record<string,unknown>
}
// The fake native panel is internal to the lab. It has the same HTTP paths and data shape.
const mock=createServer(async(req,res)=>{
  try{
    if(req.headers.host!==new URL(mockUrl).host)return json(res,{},403)
    if(req.method==='GET'&&req.url===alarmPath)return json(res,{timezone:'Asia/Shanghai',alarms:alarmState.alarms.slice().sort((a,b)=>a.at-b.at)})
    if(req.method==='GET'&&req.url==='/api/worlds')return json(res,{worlds:[{id:'desktop-pet',status:'inactive'}]})
    if(req.method==='POST'&&req.url?.startsWith(memoryPath)&&req.headers.origin===mockUrl){
      const method=req.url.slice(memoryPath.length)
      if(['tree','read','write','remove'].includes(method))return json(res,await invoke(method,(await readArgs(req)).args as unknown[]))
    }
    json(res,{},404)
  }catch{json(res,{},400)}
})
mock.listen(0,'127.0.0.1');await once(mock,'listening')
const mockUrl='http://127.0.0.1:'+(mock.address() as {port:number}).port
const world=new PocketWorld({dataDir:local,botDir:local,cfg:{enabled:true,consoleUrl:mockUrl,preset:fish?'sushifish':'xingli'}})
const host={} as WorldHost
if(!smoke&&process.argv.includes('--desktop'))Object.assign(host,{modelFacts:{accepts:()=>false}})
await world.start(host)
console.log('记忆样本 · '+(source?'原生 GitMem':'模拟接口')+' · 原生桌宠 inactive')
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
  '/sushifish.webp':'assets/wallpapers/sushifish.webp','/themes.css':'web/themes.css',
  '/xingli.webp':'assets/wallpapers/xingli.webp','/glass.css':'web/glass.css',
  '/shell.js':'web/shell.js','/shell.css':'web/shell.css','/home.js':'web/home.js','/customize.js':'web/customize.js',
  '/dates.js':'web/dates.js','/reels.js':'web/reels.js','/cinema.js':'web/cinema.js','/cinema.css':'web/cinema.css','/controls.js':'web/controls.js',
  '/hls.js':'node_modules/hls.js/dist/hls.mjs', '/scenery.js':'web/scenery.js',
  '/songbook.js':'web/songbook.js','/interests.js':'web/interests.js','/watch.js':'web/watch.js',
  '/life.js':'web/life.js','/life.css':'web/life.css',
  '/browser.js':'web/browser.js','/qq.js':'web/qq.js','/sticker-image.js':'web/sticker-image.js',
  '/stickers.js':'web/stickers.js','/sticker-tools.js':'web/sticker-tools.js',
  '/social.css':'web/social.css','/inbox.js':'web/inbox.js','/rhythm.js':'web/rhythm.js',
  '/':'sandbox/index.html','/app.js':'sandbox/app.js','/lab.css':'sandbox/lab.css','/stage.js':'sandbox/stage.js',
  '/shape.js':'sandbox/shape.js','/pocket-prop.js':'integrations/figure-shared/pocket-prop.js',
  '/status-badge.js':'integrations/figure-shared/status-badge.js',
  '/integrations/figure-shared/status-badge.js':'integrations/figure-shared/status-badge.js',
  '/companion.js':'integrations/figure-shared/companion.js','/gemini.js':'integrations/figure-shared/gemini.js','/icons.js':'node_modules/lucide/dist/umd/lucide.min.js',
  '/buddy.js':'web/buddy.js','/notes.js':'web/notes.js','/study.css':'web/study.css',
  '/arcade.js':'web/arcade.js','/arcade.css':'web/arcade.css',
  '/memory.js':'web/memory.js','/phone.css':'web/phone.css','/panel.js':'dist/panel.js','/style.svg':'sandbox/style.svg','/phone.js':'web/phone.js',
  '/panel-test.js':'sandbox/panel-test.js','/panel-test':'sandbox/panel-test.html',
  '/figure-test':'sandbox/figure-test.html','/figure-test.js':'sandbox/figure-test.js',
  '/integrations/figure-shared/pocket-prop.js':'integrations/figure-shared/pocket-prop.js'
}
const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'}
const lab=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' http://127.0.0.1:* blob:; worker-src blob:; media-src 'self' http://127.0.0.1:* blob:; frame-src 'self' https:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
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
        case '/api/demo-qq':{
          if(!preview)return json(res,{},404)
          const to=a.private?'private:1':'group:1'
          const text=a.private?'测试私聊样本':'今晚一起去看流星吧！'
          world.outputTap().onEvent({type:'response.output_item.done',item:{type:'function_call',name:'qq_send',
            status:'completed',arguments:JSON.stringify({to,text})}} as never)
          phase(['qq_send']);phase([])
          return json(res,{ok:true})
        }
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
    if(path==='/package.json')return json(res,{version:JSON.parse(await readFile(join(root,'package.json'),'utf8')).version})
    let asset=Object.hasOwn(fixed,path)?join(root,fixed[path]):''
    if(/^\/web\/(?:figure-frame\.js|kit\/(?:body|rig)\.js|i18n(?:\/(?:zh|en))?\.js)$/.test(path))asset=join(kit,'..',path.slice(5))
    if(/^\/frame\/(xingli|kitten)-pocket$/.test(path)){
      asset=join(kit,'..','figure-frame.html')
      res.setHeader('Content-Security-Policy',"sandbox allow-scripts;default-src 'none';script-src "+origin+";img-src "+origin+" data: blob:;style-src 'unsafe-inline';connect-src "+origin+"/packs/"+path.slice(7)+"/;frame-ancestors "+origin)
    }
    if(/^\/packs\/(xingli|kitten)-pocket\/(?:figure\.json|model\.json|(?:pocket-entry|pocket-prop|companion|gemini|status-badge|figure|face)\.js|(?:tex|feat)\/[\w-]+\.png)$/.test(path)){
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
    res.writeHead(200,{'content-type':mime[extname(asset)]})
    if(path==='/themes.css')return res.end(wallpaperUrls(data.toString(),false))
    res.end(path==='/controls.js'?data.toString().replace("import('hls.js')","import('/hls.js')"):data)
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
  if(isolated)await rm(local,{recursive:true,maxRetries:3})
  console.log('沙盒已退出，手机与两个监听均已关闭')
}
process.once('SIGINT',stop);process.once('SIGTERM',stop)
lab.listen(port,'127.0.0.1')
await once(lab,'listening')
port=(lab.address() as {port:number}).port
origin='http://127.0.0.1:'+port
console.log('口袋手机 · '+origin+' · 输入 q 回车退出')
if(!smoke&&(process.stdin.isTTY||preview)){
  process.stdin.setEncoding('utf8')
  process.stdin.on('data',s=>{if(String(s).trim().toLowerCase()==='q')void stop()})
}
if(smoke){
  try{
    const home=await fetch(origin)
    assert.equal(home.status,200)
    const css=await (await fetch(origin+'/themes.css')).text()
    assert.ok(css.includes('.screen[data-style=sushifish]'))
    if(css.includes('/sushifish.webp'))assert.equal((await fetch(origin+'/sushifish.webp')).status,200)
    else assert.ok(css.includes('--fish-portrait:none'))
    assert.match((await (await fetch(origin+'/package.json')).json()).version,/^\d+\.\d+\.\d+/)
    for(const path of ['/phone.js','/songbook.js','/watch.js','/interests.js','/notes.js','/buddy.js','/study.css','/arcade.js','/arcade.css','/browser.js','/life.js','/memory.js','/stickers.js','/qq.js','/sticker-image.js','/phone.css','/life.css','/home.js','/shell.js','/customize.js','/cinema.js','/dates.js','/reels.js','/controls.js','/scenery.js','/shell.css','/cinema.css','/glass.css','/hls.js','/xingli.webp']){
      const asset=await fetch(origin+path)
      assert.equal(asset.status,200,path)
      assert.equal(asset.headers.get('content-type'),mime[extname(path)],path)
      assert.ok((await asset.arrayBuffer()).byteLength,path)
    }
    const headers={cookie:home.headers.get('set-cookie')!.split(';')[0],origin,'content-type':'application/json'}
    const events=await fetch(origin+'/api/events',{headers})
    assert.equal(events.status,200)
    const call=async (key:string,body:Record<string,unknown>={})=>{
      const r=await fetch(origin+'/api/'+key,{method:'POST',headers,body:JSON.stringify(body)})
      assert.equal(r.status,200)
      return await r.json()
    }
    assert.equal((await call('state')).rev,0)
    assert.equal((await call('stickers')).items.length,preview?1:0)
    assert.equal((await fetch(origin+'/api/sticker-picture',{method:'POST'})).status,403)
    assert.equal((await call('demo-alarm')).data.items[0].verified,true)
    const rows=(await call('memory')).rows
    assert.equal(rows.length,6)
    assert.equal((await call('state')).standalone,true)
    const path='handoffs/星图计划.md'
    const before=await call('memory',{path})
    const content='中文交接更新'
    const draft={op:'write',path,baseRevision:before.revision,content}
    const plan=await call('memory-prepare',draft)
    assert.equal((await call('memory',{path})).content,before.content)
    const confirm=async(token:string)=>call('memory-confirm',{token,confirm:true})
    const write=await confirm(plan.token)
    assert.equal(write.ok,true);assert.equal(write.committed,!!source)
    assert.equal((await call('memory',{path})).content,content)
    for(const op of ['write','remove']){
      const stale=await call('memory-prepare',op==='write'?draft:{op,path,baseRevision:before.revision})
      assert.equal((await confirm(stale.token)).conflict,true)
    }
    const removal=await call('memory-prepare',{op:'remove',path,baseRevision:write.revision})
    assert.equal((await call('memory',{path})).content,content)
    const deleted=await confirm(removal.token)
    assert.equal(deleted.ok,true);assert.equal(deleted.committed,!!source)
    assert.ok(!(await call('memory')).items.includes(path))
    if(source){
      const {commits}=await invoke('history',[path]) as {commits:{fullHash:string}[]}
      assert.equal(commits.length,3)
      const at=async(i:number)=>(await invoke('at',[commits[i].fullHash,path]) as {content:string}).content
      assert.equal(await at(1),content);assert.equal(await at(2),before.content)
      console.log('原生 GitMem · 3 个版本，历史原稿、编辑稿逐字读回通过')
    }
    console.log('读、预览不落盘、确认写入、过期版本写/删双拒绝、确认移除通过')
    assert.equal((await call('act',{op:'save',text:'高数',rev:0,requestId:'check'})).failed,false)
    assert.equal((await call('notes',{q:'高数'})).items.length,1)
    if(preview){
      const {checkPreview}=await import('./check-preview.ts')
      await checkPreview(call,async(key,arg)=>{
        const r=await fetch(origin+'/api/'+key,{method:'POST',headers,body:JSON.stringify(arg)})
        await r.text()
        return r.status
      })
    }
    assert.equal((await fetch(origin+'/api/state',{method:'POST'})).status,403)
    console.log('页面、推送、状态、闹钟、记忆、保存与检索 200，未授权请求 403')
  }finally{
    await stop()

  }
}
