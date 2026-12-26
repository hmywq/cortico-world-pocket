import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
const html=readFileSync('sandbox/index.html','utf8')
const layout=html.slice(html.indexOf('<div class="phone">'),html.indexOf('<div class="detailActions">'))
if(!layout.includes('id="view"'))throw Error('未找到手机模板')
const style=readFileSync('sandbox/lab.css','utf8').replace(':root',':host')
  .replaceAll("url('/style.svg')",'none')+
  '.panel{max-width:400px;margin:0 auto;padding:6px 10px}.panel>.muted{margin:4px 0}.screen{height:clamp(362px,calc(100dvh - 372px),620px)}@media(max-height:800px){.appbar{padding:6px 18px}.status{padding-block:9px 5px}.camera{top:6px}.gesture{margin:4px auto}nav{padding-block:3px}.panel .row button{padding:8px 12px}.panel .hero{padding:10px 14px}}.panel pre{white-space:pre-wrap;overflow-wrap:anywhere}'
await build({entryPoints:['web/panel.js'],format:'esm',bundle:true,outfile:'dist/panel.js',target:'es2022',minify:true,
  plugins:[{name:'pocket-skin',setup(b){
    b.onResolve({filter:/^pocket:skin$/},()=>({path:'skin',namespace:'pocket'}))
    b.onLoad({filter:/.*/,namespace:'pocket'},()=>({contents:'export const layout='+JSON.stringify(layout)+', style='+JSON.stringify(style)}))
  }}]})
