import {execFileSync} from 'node:child_process'
import {copyFileSync,readFileSync,existsSync,mkdtempSync,rmSync,realpathSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve,join} from 'node:path'
import {checkMarket} from './check-market.mjs'
import assert from 'node:assert/strict'
const pkg=JSON.parse(readFileSync('package.json','utf8'))
const run=(...args)=>execFileSync(process.execPath,[process.env.npm_execpath,...args],{encoding:'utf8'})
assert(process.env.npm_execpath,'请使用 pnpm release:windows')
const dest=resolve('dist',pkg.name+'-'+pkg.version+'.tgz')
const zip=dest.replace(/\.tgz$/,'-windows.zip')
assert(!existsSync(dest)&&!existsSync(zip),'同版本产物已经存在')
run('pack','--pack-destination','dist')
assert(existsSync(dest))
const tmp=mkdtempSync(join(process.cwd(),'.sandbox','release-'))
try{
  execFileSync('tar.exe',['-xzf',dest,'-C',tmp,'--strip-components','1'])
  checkMarket(tmp)
  // Coopanion uses pnpm add <directory>, which links the directory without installing its dependencies.
  copyFileSync('pnpm-lock.yaml',join(tmp,'pnpm-lock.yaml'))
  execFileSync(process.execPath,[process.env.npm_execpath,'install','--ignore-workspace','--prod','--frozen-lockfile',
    '--ignore-scripts','--config.node-linker=hoisted','--config.package-import-method=copy'],{cwd:tmp,stdio:'inherit'})
  const fromZip=createRequire(join(tmp,'package.json'))
  for(const dep of Object.keys(pkg.dependencies)){
    const entry=dep==='pdfjs-dist'?'pdfjs-dist/legacy/build/pdf.mjs':dep
    assert(realpathSync(fromZip.resolve(entry)).startsWith(join(tmp,'node_modules')+'\\'),'本机目录缺少依赖 '+dep)
  }
  const omit=['.bin','.pnpm','.modules.yaml','.pnpm-workspace-state-v1.json','pnpm-lock.yaml','*.map','tests']
  execFileSync('tar.exe',['-a','-cf',zip,...omit.map(item=>'--exclude='+item),'-C',tmp,'.'])
  console.log('npm 包',dest,'\nWindows 手动安装包',zip)
}finally{rmSync(tmp,{recursive:true,force:true,maxRetries:3})}
