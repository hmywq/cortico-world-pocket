import {afterEach,expect,it,vi} from 'vitest'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {PocketWorld} from '../src/index.ts'
import {Reader} from '../src/reader.ts'
import type {Player,Video} from '../src/player.ts'
import {estimateTokens} from '../src/surf/snapshots.ts'

type Request={op:string,app?:string,args?:Record<string,unknown>}
type Menu={apps:string[],next?:Request}
const cleanups:Array<()=>Promise<void>>=[]
afterEach(async()=>{
  vi.restoreAllMocks()
  while(cleanups.length)await cleanups.pop()!()
})

async function lab(hidePrivate=false){
  const root=mkdtempSync('.sandbox-menu-')
  let video:Video|null=null
  const player:Player={
    open:vi.fn(async(bvid,page)=>{video={bvid,page}}),close:vi.fn(async()=>{video=null}),
    control:vi.fn(),state:()=>video,frame:vi.fn()
  }
  const reader=new Reader()
  const world=new PocketWorld({dataDir:root,botDir:root,cfg:{enabled:true,consoleUrl:'',hidePrivate}},reader,()=>player)
  const setDesktop=(desktop?:object)=>Object.defineProperty(world,'desktop',{value:desktop,configurable:true,writable:true})
  cleanups.push(async()=>{
    setDesktop()
    await world.stop()
    rmSync(root,{recursive:true})
  })
  await world.start({} as never)
  const call=async(request:Request,cap=200)=>{
    const reply=await world.tools()[0].handler(request,{} as never) as {text:string,failed?:boolean}
    expect(estimateTokens(reply.text),JSON.stringify(request)).toBeLessThanOrEqual(cap)
    return JSON.parse(reply.text)
  }
  const open=(app?:string)=>call({op:'open',app})
  return {world,call,open,reader,player,setDesktop}
}

it('新机的每一页都有可照抄的下一步，按示例搜歌、选片、落子、看相册和便签',async()=>{
  const {world,call,open,reader}=await lab()
  const first=await call({op:'state'})
  expect(first.example).toMatchObject({op:'open',app:'music'})
  expect((await open()).example).toEqual(first.example)
  const track={title:'晴天',author:'测试',bvid:'ne:123',duration:'2:00'}
  vi.spyOn(reader.songs,'search').mockResolvedValue([track])
  vi.spyOn(reader,'read').mockResolvedValue({items:[{bvid:'BV1234567890',title:'雪山'}]} as never)
  for(const {id} of world.apps.list()){
    const page=await open(id)
    expect(page.hint,id).toBeTruthy()
    expect(page.example?.op,id).toBeTruthy()
    expect((await call({op:'state'})).example,id).toEqual(page.example)
  }
  const songs=await call((await call(first.example)).example,500)
  expect(songs.example).toEqual({op:'song',args:{do:'play',bvid:track.bvid}})
  const films=await call((await open('cinema')).example,650)
  expect(films.example).toEqual({op:'cinema',args:{do:'play',bvid:'BV1234567890'}})
  const game=await call((await open('arcade')).example,440)
  expect(game.id).toBe('three')
  expect((await call(game.example,440)).moves).toBe(1)
  await call({op:'arcade',args:{do:'leave'}},440)
  for(const id of ['album','notes']){
    const result=await call((await open(id)).example,420)
    expect(result).toMatchObject({ok:true,items:[]})
  }
})

it('容错不混用内层 op 和 do，不放行错页、私有操作或冒名扩展',async()=>{
  const {world,call,reader}=await lab()
  const search=vi.spyOn(reader.songs,'search').mockResolvedValue([])
  for(const raw of [{op:'music',do:'search',q:'晴天'},{op:'song',args:{op:'search',q:'晴天'}},
    {do:'song',args:{do:'search',q:'晴天'}},{op:'song',do:'search',args:{q:'晴天'}}]){
    expect((await call(raw as Request,500)).ok).toBe(true)
  }
  expect(search).toHaveBeenCalledTimes(4)
  const invalid=await call({op:'song',args:{op:'play',do:'search',q:'冲突'}})
  expect(invalid).toMatchObject({ok:false,example:{op:'song',args:{do:'search'}}})
  expect(search).toHaveBeenCalledTimes(4)
  expect(await call({op:'song',args:{do:'search'}})).toMatchObject({ok:false,example:{op:'song',args:{do:'search',q:'晴天'}}})
  expect(await call({op:'photos',args:{do:'list'}})).toMatchObject({ok:false,example:{op:'open',app:'album'}})
  expect((await call({op:'song',args:{op:'refresh'}})).ok).toBe(false)
  expect((await call({op:'song',app:'album',args:{do:'search',q:'x'}})).ok).toBe(false)
  expect((await call({op:'cowatch',args:{on:true}})).ok).toBe(false)
  expect((await call({op:'save',text:'x',rev:0,requestId:'bad'} as Request)).ok).toBe(false)
  expect((await world.panel('state') as {rev:number}).rev).toBe(0)
})

it('state、open 和收起后的菜单可用 next 浏览全部已安装项',async()=>{
  const {world,call,open}=await lab()
  const schema=JSON.stringify(world.tools())
  for(let i=0;i<40;i++)world.apps.add({name:'自定义应用'+i,url:'https://example.org/apps/'+i})
  const hidden=world.apps.list().find(a=>a.name==='自定义应用12')!
  world.apps.install(hidden.id,false)
  const installed=world.apps.list().map(a=>a.id+' '+a.name)
  const all=async(first:Menu)=>{
    const labels:string[]=[]
    let page=first
    for(let i=0;i<installed.length;i++){
      expect(page.apps.length).toBeGreaterThan(0)
      labels.push(...page.apps)
      if(!page.next)break
      expect(page.next).toEqual({op:'apps',args:{offset:labels.length}})
      page=await call(page.next)
    }
    expect(labels).toEqual(installed)
  }
  const rest=await call({op:'state'})
  expect(rest).toMatchObject({ok:true,phase:'rest',summary:'手机已收起',switch:expect.stringMatching(/open.*app/)})
  await all(rest)
  const home=await open()
  expect(home).toMatchObject({app:'home',summary:'手机桌面'})
  await all(home)
  const notes=await open('notes')
  expect(notes).toMatchObject({app:'notes',summary:'便签页',rev:0,actions:{save:expect.stringContaining('requestId')}})
  await all(notes)
  expect(await call({op:'state'})).toEqual(notes)
  expect(await call({op:'close'})).toMatchObject({ok:true,phase:'rest'})
  await all(await call({op:'state'}))
  expect((await open(hidden.id)).ok).toBe(false)
  expect(JSON.stringify(world.tools())).toBe(schema)
})

it('扩展长页面保留可调用动作、当前页摘要和菜单翻页',async()=>{
  const {world,call,open}=await lab()
  const actions=Array.from({length:6},(_,i)=>({op:'action'+i,label:'扩展动作说明'.repeat(2),input:'查询参数说明'.repeat(2)}))
  world.apps.register({id:'extra',name:'扩展',icon:'compass',actions,
    render:()=>({title:'测试扩展',text:'很长的扩展页面内容'.repeat(45)}),run:vi.fn()})
  const current=await open('extra')
  expect(current).toMatchObject({app:'extra',summary:'测试扩展',apps:expect.arrayContaining(['clock 闹钟'])})
  expect(current.actions.map((a:{op:string})=>a.op)).toEqual(actions.map(a=>a.op))
  expect(current.next?(await call(current.next)).apps:current.apps).toContain('extra 扩展')
  expect((await call({op:'action0',app:'extra',args:{q:'测试'}})).ok).toBe(true)
})

it('实际空相册、听歌、便签和影片列表在工具出口收到对应提示',async()=>{
  const {world,call,open}=await lab()
  const tv=await open('cinema')
  expect(tv.switch).toContain('home')
  expect(tv.apps).toEqual(expect.arrayContaining(['arcade 口袋游乐厅','music 听歌','cinema 小电视']))
  const list=await call({op:'cinema',args:{do:'list'}},650)
  expect(list).toMatchObject({ok:true,items:[],hint:expect.stringMatching(/reels.*search/)})
  await open('album')
  expect(await call({op:'photos',args:{do:'list'}},420)).toMatchObject({ok:true,total:0,items:[],hint:expect.stringContaining('相册')})
  expect(await world.panel('album')).toEqual({total:0,items:[]})
  expect(await call({op:'song',args:{do:'list'}},500)).toMatchObject({ok:true,items:[],hint:expect.stringContaining('收藏')})
  expect(await call({op:'song',args:{do:'search',q:'找不到',source:'local'}},500)).toMatchObject({ok:true,items:[],hint:expect.stringContaining('未找到')})
  expect(await call({op:'notes',args:{q:'找不到'}})).toMatchObject({ok:true,items:[],hint:expect.stringContaining('筛选')})
  expect(await call({op:'cinema',args:{do:'history'}},650)).toMatchObject({ok:true,items:[],hint:'暂无观影记录'})
  expect(await call({op:'apps',args:{offset:100}})).toMatchObject({ok:true,apps:[],hint:expect.stringContaining('第一页')})
  expect(await call({op:'save',args:{text:'有便签了',rev:0,requestId:'menu-test'}})).toMatchObject({ok:true,rev:1})
  const populated=await call({op:'notes'})
  expect(populated.items).toHaveLength(1)
  expect(populated).not.toHaveProperty('hint')
})

it('长歌单目录不会挤掉空收藏说明',async()=>{
  const {call}=await lab()
  for(let i=0;i<20;i++)expect((await call({op:'song',args:{do:'create',name:'新建歌单名称'.repeat(3)+i}},500)).ok).toBe(true)
  expect(await call({op:'song',args:{do:'list'}},500)).toMatchObject({ok:true,items:[],hint:expect.stringContaining('收藏')})
})

it('已保护的数据不进入摘要或空列表提示，失败保持错误回执',async()=>{
  const {call,open}=await lab(true)
  await open('album')
  const denied=await call({op:'photos',args:{do:'list'}},420)
  expect(denied).toEqual({ok:false,error:'录屏保护已开启'})
  await open('about')
  expect(await call({op:'appearance',args:{do:'interests'}},420)).toMatchObject({ok:true,items:[],hidden:true,hint:expect.stringContaining('已隐藏')})
})

it('读取桌面的静音状态，回执区分后台播放和前台窗口',async()=>{
  const {world,call,open,reader,player,setDesktop}=await lab(true)
  const guard={quiet:true}
  const command=vi.fn()
  setDesktop({focusGuard:guard,command,send:vi.fn(),leave:vi.fn(),close:vi.fn()})
  vi.spyOn(reader,'availability').mockResolvedValue({title:'不应外显的影片标题',unavailable:false})
  expect(await call({op:'state'})).toMatchObject({phase:'rest',summary:'后台静音 · 手机已收起'})
  expect(await open('notes')).toMatchObject({app:'notes',summary:'后台静音 · 便签页'})
  expect(command).not.toHaveBeenCalledWith('unfold')
  const play=()=>call({op:'play',args:{bvid:'BV1234567890'}})
  expect(await play()).toMatchObject({ok:true,window:'background',summary:'后台静音'})
  expect(player.open).toHaveBeenCalledWith('BV1234567890',1)
  const current=await call({op:'state'})
  expect(current).toMatchObject({app:'browser',summary:'后台静音 · 当前视频',video:{title:'视频'}})
  expect(JSON.stringify(current)).not.toMatch(/不应外显|BV1234567890/)
  guard.quiet=false
  expect(await play()).toMatchObject({ok:true,window:'opened'})
  expect(world.phone.state().app).toBe('video')
})

it('静态工具和两份 LF 提示词同步',async()=>{
  const {world}=await lab()
  const env=readFileSync('ENV_PROMPT.md','utf8')
  const raw=readFileSync('describe.json','utf8')
  expect(world.tools().map(({name})=>name)).toEqual(['pocket_use'])
  expect(JSON.parse(raw).prompts[0].content).toBe(env)
  expect(env).not.toContain('\r')
  expect(raw).not.toMatch(/\r|\\r/)
  expect(Buffer.byteLength(env)).toBeLessThanOrEqual(950)
  expect([...env].length).toBeLessThanOrEqual(340)
})
