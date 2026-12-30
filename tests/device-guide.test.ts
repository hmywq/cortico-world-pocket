import {expect,it} from 'vitest'
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {renderWorldEnvPrompt} from 'cortico/core/prefix.ts'
import {PocketWorld} from '../src/index.ts'

it('覆盖模板引用包内固定说明，机名和主题只影响伴随包，不更改提示或工具',async()=>{
  const dir=mkdtempSync('.sandbox-guide-')
  const cfg={enabled:true,consoleUrl:'',preset:'sushifish' as const}
  const world=new PocketWorld({dataDir:dir,botDir:dir,cfg})
  const deploymentDir=join(dir,'prompts')
  const override=join(deploymentDir,'worlds','pocket')
  const pack=join(dir,'figures','gemini-pet-pocket')
  const marker=join(pack,'pocket-state.json')
  const signal=()=>JSON.parse(readFileSync(marker,'utf8'))
  const template=readFileSync('ENV_PROMPT.md','utf8').trim()
  const prefix=async()=>JSON.stringify([world.tools(),await renderWorldEnvPrompt(world,{deploymentDir})])
  try{
    mkdirSync(pack,{recursive:true});writeFileSync(marker,'{}')
    expect((await renderWorldEnvPrompt(world)).text).toBe(template)
    mkdirSync(override,{recursive:true})
    writeFileSync(join(override,'ENV_PROMPT.md'),'{{pocketGuide}}\n偏爱海洋。')
    await world.start({} as never)
    const before=await prefix()
    expect((await renderWorldEnvPrompt(world,{deploymentDir})).text).toEqual(template+'\n偏爱海洋。')
    const json=Array.from(template.matchAll(/\{"op":"(?:state|open)"[^}]*\}/g),m=>JSON.parse(m[0]))
    expect(json).toEqual([{op:'state'},{op:'open',app:'cinema'}])
    for(const request of json){
      const r=await world.tools()[0].handler(request,{} as never) as {text:string}
      expect(JSON.parse(r.text)).toMatchObject({ok:true,apps:expect.arrayContaining(['cinema 小电视'])})
    }
    const original=signal()
    expect(original).toMatchObject({app:'cinema',device:{name:'鲸海 Pro',style:'sushifish',mode:'light'}})
    await world.execute('act',{op:'rename',name:'星海小米 15'})
    const lease=signal()
    await world.panel('theme',{style:'xingli',mode:'dark'})
    expect(signal()).toMatchObject({id:lease.id,device:{name:'星海小米 15',style:'xingli',mode:'dark'}})
    expect(Object.keys(signal().device).sort()).toEqual(['mode','name','style'])
    expect(await prefix()).toBe(before)
    await world.execute('act',{op:'close'})
    expect(signal()).not.toHaveProperty('device')
  }finally{await world.stop();rmSync(dir,{recursive:true,force:true})}
})
