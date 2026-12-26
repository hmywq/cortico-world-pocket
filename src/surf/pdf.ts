import { Worker, parentPort, workerData } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

type Page={pages:number,text:string,image?:Uint8Array}
type Job={data:Uint8Array,page:number,visual:boolean}

// Keep parsing, fonts and raster work off the host's event loop. The original stays in the snapshot.
export function pdfPage(job:Job,signal:AbortSignal):Promise<Page>{
  signal.throwIfAborted()
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{pocketPdf:job},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:256}})
    const abort=()=>{void worker.terminate();reject(signal.reason)}
    signal.addEventListener('abort',abort,{once:true})
    worker.once('message',(result:Page&{error?:string})=>{
      if(result.error)reject(new Error(result.error))
      else resolve(result)
      void worker.terminate()
    })
    worker.once('error',()=>reject(new Error('无法解析 PDF，请检查文件或渲染组件')))
    worker.once('exit',()=>{
      signal.removeEventListener('abort',abort)
      reject(new Error('PDF 渲染提前结束'))
    })
  })
}

async function render({data,page,visual}:Job):Promise<Page|{error:string}>{
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
  const root=dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
  const load=getDocument({data:new Uint8Array(data),isEvalSupported:false,disableAutoFetch:true,
    maxImageSize:16000000,canvasMaxAreaInBytes:64000000,verbosity:0,
    standardFontDataUrl:join(root,'standard_fonts')+'/',cMapUrl:join(root,'cmaps')+'/',cMapPacked:true,wasmUrl:join(root,'wasm')+'/'})
  try{
    const doc=await load.promise
    if(page>doc.numPages)return {error:'PDF 共 '+doc.numPages+' 页，请检查页码'}
    const p=await doc.getPage(page)
    const content=await p.getTextContent()
    const text=content.items.map(it=>'str' in it?it.str+(it.hasEOL?'\n':' '):'').join('').trim()
    const result:Page={pages:doc.numPages,text}
    if(visual){
      const box=p.getViewport({scale:1})
      const viewport=p.getViewport({scale:1440/Math.max(box.width,box.height)})
      const factory=doc.canvasFactory as {create(w:number,h:number):{canvas:HTMLCanvasElement&{toBuffer(type:string):Buffer},context:CanvasRenderingContext2D}}
      const {canvas,context}=factory.create(Math.ceil(viewport.width),Math.ceil(viewport.height))
      await p.render({canvas,canvasContext:context,viewport}).promise
      result.image=canvas.toBuffer('image/png')
    }
    return result
  }finally{await load.destroy()}
}
if(parentPort&&workerData?.pocketPdf){
  void render(workerData.pocketPdf).then(result=>parentPort!.postMessage(result),()=>parentPort!.postMessage({error:'PDF 损坏、加密或无法渲染'}))
}
