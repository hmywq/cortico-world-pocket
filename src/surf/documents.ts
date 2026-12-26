import {ReadError,validatePublicUrl,type ReadOperation} from './network.ts'
import type {Material} from './snapshots.ts'
import {pdfPage} from './pdf.ts'

export type Visual=(url:string,page:number,signal:AbortSignal)=>Promise<{bytes:Uint8Array,pages:number,title:string}>
type Options={mode?:'auto'|'text'|'visual',page?:number}
function imageMime(b:Buffer){
  if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png'
  if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg'
  if(/^GIF8[79]a$/.test(b.subarray(0,6).toString()))return 'image/gif'
  if(b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP')return 'image/webp'
}
export async function documentPage(input:string,options:Options,op:ReadOperation,visual?:Visual,saved?:Uint8Array):Promise<Material>{
  const original=validatePublicUrl(input)
  const page=options.page??1,mode=options.mode??(options.page?'visual':'auto')
  const response=saved?{url:original.href,status:200,headers:{'content-type':'application/pdf'},body:Buffer.from(saved)}
    :await op.get(original.href)
  if(response.status!==200)throw Error('网页未允许读取，状态 '+response.status)
  const url=validatePublicUrl(response.url)
  if(!url.hash)url.hash=original.hash
  const type=response.headers['content-type']?.toLowerCase()??'',bytes=response.body
  const base={kind:'page' as const,key:'page:'+original.href,source:url.href,title:url.hostname}
  if(bytes.subarray(0,5).toString()==='%PDF-'||type.includes('application/pdf')){
    const result=await pdfPage({data:bytes,page,visual:mode!=='text'},op.signal)
    return {...base,title:'PDF · '+url.hostname,scope:{kind:'pdf',page,pages:result.pages},pdf:bytes,
      units:[{kind:'text',text:result.text||'本页没有可提取的文字'}],
      image:result.image?{bytes:result.image,mime:'image/png',name:'page-'+page+'.png',fallbackText:'PDF 第 '+page+'/'+result.pages+' 页'}:undefined}
  }
  const mime=imageMime(bytes)
  if(mime){
    if(mode==='text'||page!==1)throw Error('图片直链请使用 auto 或 visual，只支持第 1 页')
    return {...base,title:'原图 · '+url.hostname,scope:{kind:'image'},units:[],
      image:{bytes,mime,name:'image.'+mime.slice(6),fallbackText:'公开图片原件 · '+url.hostname}}
  }
  if(!/^(text\/(html|plain|markdown)|application\/xhtml\+xml)(;|$)/i.test(type))throw Error('未识别的格式，仅支持网页、公开文本、图片或 PDF')
  if(page!==1&&mode!=='visual')throw Error('网页分屏请用 visual')
  if(mode!=='visual'){
    const charset=type.match(/charset\s*=\s*["']?([\w-]+)/)?.[1]??bytes.subarray(0,8192).toString('latin1').match(/<meta\b[^>]*\bcharset\s*=\s*["']?([\w-]+)/i)?.[1]??'utf-8'
    const html=new TextDecoder(charset).decode(bytes)
    if(/^text\/(plain|markdown)/.test(type))return {...base,scope:{},units:[{kind:'text',text:html}]}
    try{
      const text=(await import('./page.ts')).extractHtml(html,url.href)
      if(mode==='text'||!text.scope.mayNeedRendering||!visual)return text
    }catch(e){
      if(mode==='text'||url.hash||!(e instanceof ReadError)||e.kind!=='content_unavailable')throw e
    }
  }
  if(!visual)throw Error('网页画面需要 Windows 独立手机，请用 text 阅读正文')
  const shot=await visual(url.href,page,op.signal)
  return {...base,title:shot.title||url.hostname,scope:{kind:'visual',page,pages:shot.pages},units:[],
    image:{bytes:shot.bytes,mime:'image/jpeg',name:'web.jpg',fallbackText:'网页第 '+page+'/'+shot.pages+' 屏 · '+url.hostname}}
}
