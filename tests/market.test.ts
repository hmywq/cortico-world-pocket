import {it,expect,vi} from 'vitest'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import type {WorldHost} from 'cortico/core/types.ts'
import definition,{PocketWorld} from '../src/index.ts'
import {deployment,executable,webviewHelp} from '../src/desktop.ts'
import {Native} from '../src/native.ts'

it('新装默认保护 QQ，只有一个模型入口',()=>{
 expect(definition.defaults()).toMatchObject({enabled:false,consoleUrl:'auto',showPrivatePreview:false})
 expect(definition.describe?.tools.map(t=>t.name)).toEqual(['pocket_use'])
})
it('提示词原文与自描述逐字一致，文件和 JSON 字符串都只用 LF 换行',()=>{
 const env=readFileSync('ENV_PROMPT.md','utf8')
 const raw=readFileSync('describe.json','utf8')
 expect(env).not.toContain('\r')
 expect(raw).not.toMatch(/\r|\\r/)
 expect(JSON.parse(raw).prompts[0].content).toBe(env)
})
it.each(['PocketPhone','PocketPlayer'] as const)('源码和发布目录都从包内解析 %s',name=>{
 const root=join(process.cwd(),'模拟安装 空格#号','node_modules','cortico-world-pocket')
 for(const path of ['src/desktop.ts','dist/src/desktop.js']){
   expect(executable(name,pathToFileURL(join(root,path)).href)).toBe(join(root,'dist','player',name+'.exe'))
 }
})
it('自定义控制台端口含 BOM，异常配置不连接别的实例',()=>{
 const dir=mkdtempSync('.sandbox-port-')
 const write=(data:string)=>writeFileSync(join(dir,'config.json'),data)
 try{
   expect(deployment(dir).port).toBe(17788)
   write('\uFEFF{"web":{"port":32198},"worlds":{"desktop-pet":{"petX":0.23}}}')
   expect(deployment(dir)).toEqual({port:32198,pet:.23})
   for(const invalid of ['{','{"web":{"port":0}}','{"web":{"port":65536}}']){
     write(invalid)
     expect(deployment(dir).port).toBeNull()
   }
   expect(()=>new Native('http://127.0.0.1:65536',dir)).toThrow()
 }finally{rmSync(dir,{recursive:true})}
})
it('无 WebView2 的播放失败后退回浏览器，继续使用便签',async()=>{
 const dir=mkdtempSync('.sandbox-missing-')
 const w=new PocketWorld({botDir:dir,dataDir:dir,cfg:{enabled:true,consoleUrl:''}},undefined,()=>({
   open:async()=>{throw Error(webviewHelp)},close:async()=>{},control:vi.fn(),state:()=>null,frame:vi.fn()
 }))
 try{
   await w.start({} as WorldHost)
   const r=await w.execute('act',{op:'play',bvid:'BV1234567890',page:1})
   expect(r.failed).toBe(true)
   expect(r.data.error).toContain('WebView2')
   expect(w.phone.state().app).toBe('browser')
   expect((await w.execute('act',{op:'open',app:'notes'})).failed).toBe(false)
 }finally{await w.stop();rmSync(dir,{recursive:true})}
})
