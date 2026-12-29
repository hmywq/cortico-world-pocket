import {register} from 'tsx/esm/api'
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import def from '../dist/src/index.js'
register()
const {dryMountWorld}=await import('cortico/extensions/dry-mount.ts')
const {checkDescribe,exportDescribe}=await import('cortico/extensions/describe-export.ts')
const {parseExtensionManifest,EXTENSION_API_VERSIONS}=await import('cortico/extensions/manifest.ts')
const pkg=JSON.parse(readFileSync('package.json','utf8'))
const parsed=parseExtensionManifest(pkg)
assert.equal(EXTENSION_API_VERSIONS.world,6)
assert.equal(parsed.ok,true,JSON.stringify(parsed))
assert.deepEqual(parsed.warnings,[])
assert.deepEqual(def.describe.tools.map(t=>t.name),['pocket_use'])
assert.deepEqual(Object.keys(def.describe.tools[0].parameters.properties),['op','app','args'])
const env=readFileSync('ENV_PROMPT.md','utf8')
assert.equal(Buffer.byteLength(JSON.stringify(def.describe.tools)),361)
assert.ok(Buffer.byteLength(env)<=950&&Array.from(env).length<=340&&!/pocket_(read|act)|\{\{|\$\{/.test(env),'提示需保持精简静态')
const scratchDir=mkdtempSync(join(process.cwd(),'.sandbox-check-'))
const opts={packageDir:process.cwd(),scratchDir,hasWebUiClient:true}
try {
  if(process.argv.includes('--write'))writeFileSync('describe.json',JSON.stringify(await exportDescribe('world',def,opts),null,2)+'\n')
  const reports=[await dryMountWorld(def,opts),await checkDescribe('world',def,pkg.cortico.describe,opts)]
  for(const r of reports)assert.deepEqual([...r.failures,...r.warnings],[])
  console.log('Cortico World API 6 · '+reports.flatMap(r=>r.ok).length+' 项构造和自描述检查通过，零告警')
} finally {rmSync(scratchDir,{recursive:true})}
