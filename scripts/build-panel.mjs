import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
const html=readFileSync('sandbox/index.html','utf8')
const layout=html.slice(html.indexOf('<div class="phone">'),html.indexOf('<div class="detailActions">'))
if(!layout.includes('id="view"'))throw Error('未找到手机模板')
const style=readFileSync('sandbox/lab.css','utf8').replace(':root',':host')
  .replaceAll("url('/style.svg')",'none')+
  '.panel{max-width:400px;margin:12px auto;padding:10px}.panel>.muted{margin:6px 0}.screen{height:620px}.panel pre{white-space:pre-wrap;overflow-wrap:anywhere}'
await build({entryPoints:['web/panel.js'],format:'esm',bundle:true,outfile:'dist/panel.js',target:'es2022',minify:true,
  plugins:[{name:'pocket-skin',setup(b){
    b.onResolve({filter:/^pocket:skin$/},()=>({path:'skin',namespace:'pocket'}))
    b.onLoad({filter:/.*/,namespace:'pocket'},()=>({contents:'export const layout='+JSON.stringify(layout)+', style='+JSON.stringify(style)}))
  }}]})
