import {mkdirSync,cpSync,readFileSync,writeFileSync,lstatSync,realpathSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
const root=realpathSync(fileURLToPath(new URL('..',import.meta.url)))
const source=resolve(process.env.POCKET_FIGURE || 'D:/Xingli-Coopanion/data/home/companion/data/figures/xingli')
const manifest=JSON.parse(readFileSync(join(source,'figure.json'),'utf8'))
assert.equal(manifest.api,2)
const orig=manifest.id
assert.match(orig,/^[a-z0-9][a-z0-9-]{0,24}$/)
assert(!orig.endsWith('-pocket')&&typeof manifest.entry==='string'&&!manifest.entry.includes('..')&&/^(?:\.\/)?[a-zA-Z0-9_-][a-zA-Z0-9_./-]*\.js$/.test(manifest.entry))
assert.equal(typeof manifest.export,'string')
const out=join(root,'.sandbox',orig+'-pocket')
mkdirSync(join(root,'.sandbox'),{recursive:true})
assert.equal(realpathSync(join(root,'.sandbox')),join(root,'.sandbox'))
assert(!existsSync(out),'目录已存在，未覆盖本机伴随包')
assert(!manifest.vocab.some(w=>['pocket','pocketoff'].includes(w.id)),'形象包已有同名动作')
for(const file of ['companion.js','pocket-prop.js','pocket-entry.js'])assert(!existsSync(join(source,file)),'形象包文件名冲突')
assert(!out.toLowerCase().startsWith(realpathSync(source).toLowerCase()+'/')&&!out.toLowerCase().startsWith(realpathSync(source).toLowerCase()+'\\'))
cpSync(source,out,{recursive:true,filter:p=>{
  assert(!lstatSync(p).isSymbolicLink(),'不能打包链接')
  if(p===source)return true
  const name=p.slice(source.length+1).split(/[\\/]/).at(-1)
  if(name.startsWith('.')||name==='node_modules')return false
  if(lstatSync(p).isDirectory())return true
  return /\.(js|json|png|jpg|jpeg|svg|webp|ogg|wav|mp3|css|moc3|bin)$/i.test(name)
}})
for(const item of ['pocket-prop.js','companion.js'])cpSync(join(root,'integrations','figure-shared',item),join(out,item))
const entry=manifest.entry, factory=manifest.export
manifest.id=orig+'-pocket'
manifest.name={zh:(orig==='xingli'?'星璃':manifest.name.zh??orig)+' · 口袋手机',en:orig+' Pocket'}
manifest.entry='companion.js';manifest.export='createPocketBody'
if(orig!=='xingli'){
  manifest.entry='pocket-entry.js'
  manifest.effects={...manifest.effects,reach:2}
  writeFileSync(join(out,manifest.entry),
    "import {attachBody} from './companion.js'\nexport async function createPocketBody(base,opts){\n"+
    " const mod=await import(new URL("+JSON.stringify(entry)+",base).href)\n"+
    " return attachBody("+JSON.stringify(orig)+",base,opts,mod["+JSON.stringify(factory)+"])\n}\n")
}
for(const [id,zh] of [['pocket','掏手机'],['pocketoff','放手机']])
  manifest.vocab.push({id,kind:'motion',names:{zh:[zh]},about:{zh},seconds:0.6})
writeFileSync(join(out,'figure.json'),JSON.stringify(manifest,null,2)+'\n')
console.log('仅生成本地伴随包，未安装',out)
