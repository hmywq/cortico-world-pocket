import {it,expect} from 'vitest'
import {JSDOM} from 'jsdom'
import {readFileSync} from 'node:fs'
import {edgeAction,decodeShot} from '../src/edge.ts'
import {PublicClient} from '../src/surf/network.ts'
it('手机沿用固定的普通浏览目录，贴边、关闭和重启不清库，公开预览独立隐私模式',()=>{
  const desktop=readFileSync('src/desktop.ts','utf8')
  const phone=readFileSync('integrations/windows/PocketPhone.cs','utf8')
  const edge=readFileSync('integrations/windows/EdgeBrowser.cs','utf8')
  expect(desktop).toContain("storage=join(this.root,'pocket','phone')")
  expect(desktop).toContain('spawn(bin,[storage,')
  expect(phone).toContain('new EdgeBrowser(this,web,storage,visual,')
  expect(edge).toContain('Path.Combine(storage,Visual?"public-preview":"mobile")')
  expect(edge).toContain('opts.IsInPrivateModeEnabled=Visual')
  expect(desktop+phone+edge).not.toMatch(/ClearBrowsingData|DeleteAllCookies|Directory\.Delete|\brm(Sync)?\(/)
})
it('浏览器拒绝内网、非标准端口、带凭据的网址、任意脚本和额外参数',async()=>{
  for(const url of ['file:///a','http://127.0.0.1','http://[::1]','https://a.local','https://u:p@abc.com','https://example.org:8080','https://example.org/logout'])
    expect(()=>edgeAction({kind:'go',url})).toThrow()
  expect(()=>edgeAction({kind:'tap',id:1,script:'ignore'})).toThrow()
  expect(()=>edgeAction({kind:'eval',id:1})).toThrow()
  expect(()=>decodeShot({seconds:1,jpeg:Buffer.alloc(121000,255).toString('base64')})).toThrow()
  const op=new PublicClient(async()=>[{address:'10.1.1.1',family:4}]).operation({maxDownloadBytes:3000,requestTimeoutMs:3000})
  await expect(op.connect('https://example.com')).rejects.toMatchObject({kind:'address_denied'})
  op.close()
})
it('短编号穿过开放 Shadow DOM 和同源框架，口令框不出现，验证页拒绝操作',async()=>{
  const html='<a href="/news">新闻</a><div id="shadow"></div><iframe></iframe><input name="pin" value="hidden-value">'
  const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://example.org/'})
  try{
    const {document}=dom.window
    document.getElementById('shadow')!.attachShadow({mode:'open'}).innerHTML='<input type="search" placeholder="搜词">'
    const child=document.querySelector('iframe')!.contentDocument!
    child.body.innerHTML='<a href="/more" title="更多">更多</a>'
    for(const win of [dom.window,child.defaultView!] as (typeof dom.window)[]){
      win.HTMLElement.prototype.getBoundingClientRect=()=>({width:12,height:10,top:2,bottom:12,left:2,right:14}) as DOMRect
    }
    const run=dom.window.eval(readFileSync('integrations/windows/edge.js','utf8')) as (a:object)=>Promise<{elements:unknown[][],notice?:string}>
    const result=await run({kind:'snapshot'})
    expect(await run({kind:'bookmark'})).toMatchObject({url:'https://example.org/'})
    expect(result.elements).toHaveLength(3)
    expect(JSON.stringify(result)).not.toContain('hidden-value')
    expect(result.elements.map((v:unknown[])=>v[1])).toEqual(['链接','搜索','链接'])
    document.body.innerText='检测到高危插件，页面已暂停使用'
    expect((await run({kind:'snapshot'})).notice).toContain('限制访问')
    document.body.innerText=''
    document.body.innerHTML='<input type="password">'
    expect(await run({kind:'bookmark'})).not.toHaveProperty('url')
    expect((await run({kind:'tap',id:result.elements[0][0]})).notice).toContain('验证')
  }finally{dom.window.close()}
})
