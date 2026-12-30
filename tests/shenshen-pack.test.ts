import {expect,test} from 'vitest'
import {execFileSync} from 'node:child_process'
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {Gesture} from '../src/gesture.ts'

test('深深单文件包独立换装，保留原入口和预设内容，手机只向新包发送租约',()=>{
  const tmp=mkdtempSync(resolve('.sandbox-shenshen-'))
  const original='shenshen-maid-single', id=original+'-pocket'
  const root=join(tmp,'figures'), source=join(root,original), output=join(root,id)
  const gesture=new Gesture(tmp)
  try{
    mkdirSync(source,{recursive:true})
    mkdirSync(join(tmp,'scripts'))
    cpSync('scripts/pack-figure.mjs',join(tmp,'scripts/pack-figure.mjs'))
    cpSync('integrations/figure-shared',join(tmp,'integrations/figure-shared'),{recursive:true})
    const manifest=JSON.stringify({id:original,api:2,manifest:2,name:{zh:'深深'},entry:'figure.js',
      export:'createShenshenBody',presets:[{id:'shenshen-maid',pick:{outfit:'maid'}}],vocab:[{id:'bubbles'}]})
    writeFileSync(join(source,'figure.json'),manifest)
    writeFileSync(join(source,'figure.js'),'export function createShenshenBody(){}')
    writeFileSync(join(source,'.private'),'ignored')
    execFileSync(process.execPath,['scripts/pack-figure.mjs',source],{cwd:tmp})
    renameSync(join(tmp,'.sandbox',id),output)
    const read=(name:string)=>readFileSync(join(output,name),'utf8')
    const pack=JSON.parse(read('figure.json'))
    expect(pack).toMatchObject({id,entry:'pocket-entry.js',export:'createPocketBody',
      presets:[{id,pick:{outfit:'maid'}}],vocab:[{id:'bubbles'},{id:'pocket'},{id:'pocketoff'}]})
    expect(read('figure.js')).toBe(readFileSync(join(source,'figure.js'),'utf8'))
    expect(read('pocket-entry.js')).toContain('createShenshenBody')
    expect(existsSync(join(output,'shenshen.js'))).toBe(true)
    expect(existsSync(join(output,'status-badge.js'))).toBe(true)
    expect(existsSync(join(output,'.private'))).toBe(false)
    gesture.sync('music',true)
    const signal=JSON.parse(read('pocket-state.json'))
    expect(Object.keys(signal).sort()).toEqual(['app','id','until'])
    expect(signal.app).toBe('music')
    expect(signal.until).toBeGreaterThan(Date.now())
    gesture.sync('',false)
    expect(JSON.parse(read('pocket-state.json'))).toMatchObject({app:'',until:0})
    expect(readFileSync(join(source,'figure.json'),'utf8')).toBe(manifest)
    expect(existsSync(join(source,'pocket-state.json'))).toBe(false)
  }finally{gesture.sync('',false);rmSync(tmp,{recursive:true,force:true})}
})
