import assert from 'node:assert/strict'
import {readFileSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {inspect} from './check-hygiene.mjs'

export function checkMarket(root){
 const read=file=>readFileSync(join(root,file),'utf8')
 const pkg=JSON.parse(read('package.json'))
 const m=pkg.cortico
 assert.equal(pkg.name,'cortico-world-pocket')
 assert(!pkg.private&&pkg.keywords.includes('cortico-world')&&pkg.type==='module')
 assert.equal(m.kind,'world')
 assert.equal(m.api,6)
 assert.deepEqual(pkg.os,['win32'])
 assert.deepEqual(pkg.cpu,['x64'])
 for(const language of ['zh','en'])assert(m.locales[language].displayName&&m.locales[language].description)
 assert(m.screenshots.length>0&&m.screenshots.length<=8)
 assert(!Object.keys(pkg.dependencies).some(name=>name.startsWith('cortico-world-')))
 const player=['phone.html','edge.js','PocketPhone.exe','PocketPlayer.exe','WebView2Loader.dll',
   'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','LICENSE.txt']
 for(const file of [pkg.main,m.webUiClient,m.describe,'ENV_PROMPT.md','dist/integrations/figure-shared/pocket-prop.js',
   'dist/integrations/figure-shared/shenshen.js','dist/integrations/figure-shared/status-badge.js',
   'LICENSE','THIRD_PARTY_NOTICES.md','src/surf/LICENSE',...player.map(name=>'dist/player/'+name)]){
   const meta=statSync(join(root,file))
   assert(meta.isFile()&&meta.size>0,'缺少运行文件 '+file)
 }
 for(const file of [m.icon,...m.screenshots]){
   assert(/^assets\/[\w-]+\.(?:svg|png)$/.test(file))
   const bytes=readFileSync(join(root,file))
   assert(bytes.length<=(file===m.icon?512:2048)*1024)
   assert(!inspect(file,bytes),file+' 未通过隐私检查')
 }
 assert.deepEqual(JSON.parse(read(m.describe)).tools.map(t=>t.name),['pocket_use'])
 assert(read('CHANGELOG.md').split(/\r?\n/).includes('## '+pkg.version))
 assert(read('README.md').includes('v'+pkg.version))
 console.log('商城包 '+pkg.version+' · 中英双语、图标、'+m.screenshots.length+' 张预览、'+player.length+' 个 Windows 文件和单入口通过')
}

if(resolve(process.argv[1])===fileURLToPath(import.meta.url))checkMarket(process.cwd())
