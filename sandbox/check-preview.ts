import assert from 'node:assert/strict'
import {setImmediate} from 'node:timers/promises'

type Args=Record<string,unknown>
type Call=(key:string,body?:Args)=>Promise<any>

// Exercise the same HTTP entry points as the browser, with no real accounts, pets or external media.
export async function checkPreview(call:Call,status:(key:string,body:Args)=>Promise<number>){
  const state=()=>call('state')
  for(const app of ['home','notes','browser','memory','clock','stickers','album','music','footprint','about']){
    const reply=await call('act',{op:'open',app})
    assert.equal(reply.failed,false,app)
    assert.equal((await state()).phone.app,app)
  }
  for(const [mode,wall] of [['dark','aurora'],['light','mist']]){
    await call('theme',{mode,wall})
    assert.equal((await call('theme')).mode,mode)
    assert.equal((await call('theme')).wall,wall)
  }
  await call('act',{op:'rename',name:'旅途 Pro'})
  assert.equal((await state()).name,'旅途 Pro')
  console.log('10 个入口、明暗切换、壁纸与型号读回通过')
  for(const hidden of [false,true]){
    await call('demo-qq',{private:hidden})
    await setImmediate()
    const {qq}=await state()
    assert.equal(qq?.text,hidden?'内容已隐藏':'今晚一起去看流星吧！')
    assert.doesNotMatch(JSON.stringify(qq),/测试私聊样本|private:|group:/)
    await call('qq-dismiss')
  }
  const {rev,items}=await call('stickers')
  const files=[items[0].file]
  assert.equal((await call('sticker-edit',{rev,files,patch:{emotion:'可爱'}})).changed,1)
  assert.equal((await call('stickers')).items[0].emotion,'可爱')
  assert.equal((await call('read',{kind:'pick',q:'月光'})).data.items.length,1)
  console.log('QQ 群聊演出、私聊脱敏、表情检索与修改通过')
  assert.equal((await call('read',{kind:'bookmark',do:'list'})).failed,false)
  assert.equal((await call('act',{op:'play',bvid:'invalid'})).failed,true)
  assert.equal((await call('read',{kind:'page',url:'http://localhost/',mode:'auto'})).failed,true)
  assert.equal((await state()).cowatch.enabled,false)
  assert.deepEqual((await call('music',{op:'list'})).favorites,[])
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRfsAAAAASUVORK5CYII='
  const {id}=await call('photo-import',{image})
  assert.equal((await call('photo',{id})).image,image)
  assert.ok((await call('footprint')).items.length>0)
  for(const [key,arg] of [
    ['photo-import',{image:'bad'}],['footprint',{offset:40}],['theme',{wall:'invalid'}],
    ['memory-confirm',{confirm:true}],['music',{op:'invalid'}],['demo-alarm',{at:'27:01'}]
  ] as const)assert.equal(await status(key,arg),400,key)
  const before=(await state()).rev
  const save=(i:number)=>call('act',{op:'save',text:'一份便签',rev:before,requestId:'burst-'+i})
  const batch=await Promise.all(Array.from({length:12},(_,i)=>save(i)))
  assert.equal(batch.filter(r=>!r.failed).length,1)
  assert.equal((await state()).rev,before+1)
  assert.equal((await call('notes',{q:'一份便签'})).items.length,1)
  console.log('书签、异常 BV、安静播放、空歌单、相册与足迹、6 项无效请求、12 路同版本写入只落一份通过')
}
