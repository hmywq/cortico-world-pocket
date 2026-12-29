import {build} from 'esbuild'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
const html=readFileSync('sandbox/index.html','utf8')
const layout=html.slice(html.indexOf('<div class="phone">'),html.indexOf('<div class="detailActions">'))
if(!layout.includes('id="view"'))throw Error('未找到手机模板')
const style=readFileSync('sandbox/lab.css','utf8').replace(':root',':host')
  .replaceAll("url('/style.svg')",'none')+
  '.panel{max-width:400px;margin:0 auto;padding:6px 10px}.panel>.muted{margin:4px 0}.screen{height:clamp(452px,calc(100dvh - 240px),660px)}@media(max-height:800px){.appbar{padding:6px 18px}.status{padding-block:9px 5px}.gesture{margin:4px auto}nav{padding-block:3px}.panel .row button{padding:8px 12px}.panel .hero{padding:10px 14px}}.panel pre{white-space:pre-wrap;overflow-wrap:anywhere}'
const shared=style+readFileSync('web/phone.css','utf8')+['life','shell','cinema','glass','social','study','arcade'].map(n=>readFileSync('web/'+n+'.css','utf8')).join('\n')
  .replaceAll('/xingli.webp','data:image/webp;base64,'+readFileSync('assets/wallpapers/xingli.webp').toString('base64'))
const options={bundle:true,target:'es2022',minify:true,
  plugins:[{name:'pocket-skin',setup(b){
    b.onResolve({filter:/^pocket:skin$/},()=>({path:'skin',namespace:'pocket'}))
    b.onLoad({filter:/.*/,namespace:'pocket'},()=>({contents:'export const layout='+JSON.stringify(layout)+', style='+JSON.stringify(shared)}))
  }}]}
await build({...options,entryPoints:['web/panel.js'],format:'esm',outfile:'dist/panel.js'})
const desktop=await build({...options,entryPoints:['web/desktop.js'],format:'iife',write:false})
mkdirSync('dist/player',{recursive:true})
writeFileSync('dist/player/phone.html',`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self' blob:; worker-src blob:; media-src 'self' blob:; base-uri 'none'; form-action 'none'">
<style>body{margin:0;background:#f7f5ff;overflow:hidden;font:14px 'Microsoft YaHei UI',sans-serif}</style>
<main></main><script>${desktop.outputFiles[0].text.replaceAll('</script','<\\/script')}</script></html>`)
