import {execFileSync} from 'node:child_process'
import {readFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const pkg=JSON.parse(readFileSync('package.json','utf8'))
const run=(...args)=>execFileSync(process.execPath,[process.env.npm_execpath,...args],{encoding:'utf8'})
assert(process.env.npm_execpath,'请使用 pnpm release:windows')
for(const file of ['dist/player/phone.html','dist/player/PocketPhone.exe','dist/player/PocketPlayer.exe','dist/panel.js'])
  assert(existsSync(file),'请先生成 Windows 组件')
for(const dep of Object.keys(pkg.dependencies))assert(!dep.startsWith('cortico-world-'))
const dest=resolve('dist',pkg.name+'-'+pkg.version+'.tgz')
assert(!existsSync(dest),'同版本产物已经存在')
run('pack','--pack-destination','dist')
assert(existsSync(dest))
console.log('Windows 本地安装包',dest)
