import {join} from 'node:path'
import {Worker} from 'node:worker_threads'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {existsSync} from 'node:fs'
import type {LLMProviderEntry,WorldHost} from 'cortico/core/types.ts'
import type {Shot} from './player.ts'

export type Seen={description:string,model:string,attempts:number,elapsedMs:number}
export type Inspect=(frame:Shot,signal:AbortSignal)=>Promise<Seen>

// Normal ToolOutcome.blobs are archived by Core. Use the host's provider chain with an isolated,
// one-use tool result so neither the main transcript nor the log blob store receives frame bytes.
export function viewer(botDir:string,host:WorldHost):Inspect {
  return async(frame,signal)=>{
    signal.throwIfAborted()
    if(!host.modelFacts?.accepts('image/jpeg'))throw Error('当前模型未开启图片输入')
    const [{providersRoot,repoRoot},{readJsonObject},{RESOLVER_URL},{extensionsDir,resolveExtensionEntry,readInstalled}]=await Promise.all([
      import('cortico/paths.ts'),import('cortico/config-file.ts'),import('cortico/extensions/runtime.ts'),import('cortico/extensions.ts')])
    const name=readJsonObject(join(botDir,'config.json')).activeProvider
    if(typeof name!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name))throw Error('当前模型配置不存在')
    const root=providersRoot()
    const entry=readJsonObject(join(root,name,'config.json')) as unknown as LLMProviderEntry
    const spec=entry.spec
    if(!spec||spec.model!==host.modelFacts.model())throw Error('模型已切换，稍后再看')
    if(!/^[a-z0-9-]+$/.test(entry.kind))throw Error('无法加载当前模型')
    const extensions=extensionsDir(repoRoot())
    const pkg='cortico-provider-'+entry.kind
    // Resolve bundled modules from the host, even when the app was started from a shortcut.
    const resolve=createRequire(RESOLVER_URL).resolve
    let moduleUrl:string|undefined
    if(readInstalled(extensions).some(p=>p.name===pkg)){
      const dir=join(extensions,'node_modules',pkg)
      const manifest=join(dir,'package.json')
      if(existsSync(manifest))moduleUrl=pathToFileURL(resolveExtensionEntry(dir,readJsonObject(manifest))).href
    }else{
      try{moduleUrl=pathToFileURL(resolve('cortico-provider-coo')).href}
      catch{ /* Plain Cortico installations may only have built-in providers. */ }
    }
    const data=new Uint8Array(frame.jpeg)
    const worker=new Worker(new URL('./watch-worker.js',import.meta.url),{execArgv:['--import',pathToFileURL(resolve('tsx')).href,'--import',RESOLVER_URL],
      workerData:{name,root,moduleUrl,expected:spec.model,bytes:data},transferList:[data.buffer]})
    const stop=()=>void worker.terminate()
    signal.addEventListener('abort',stop,{once:true})
    try{
      signal.throwIfAborted()
      return await new Promise<Seen>((ok,bad)=>{
        worker.once('error',bad)
        worker.once('exit',()=>bad(Error('看图进程已退出')))
        worker.once('message',result=>{
          if(!result.seen)return bad(Error('识别未完成'))
          try{if(result.usage)host.reportUsage(result.usage,{label:'手机 · 看一眼',model:spec.model,charges:result.charges})}
          catch{host.log.warn('看图用量未能记入统计')}
          ok(result.seen)
        })
      })
    }finally{signal.removeEventListener('abort',stop);await worker.terminate()}
  }
}
