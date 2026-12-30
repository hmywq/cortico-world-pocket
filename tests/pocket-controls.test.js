// @vitest-environment jsdom
import {expect,it,vi} from 'vitest'
import {cinemaView} from '../web/cinema.js'
import {songbook} from '../web/songbook.js'

const $=selector=>document.querySelector(selector)
function bind(selector,fn){
 const el=typeof selector==='string'?$(selector):selector
 if(el)el.onclick=fn
}
const ui={$,esc:String,icon:()=>'',bind,drawIcons:()=>{}}

it('听歌重开和桌宠换源后，选择框显示真实搜索源，不随播放状态复位',()=>{
 const book=songbook(ui,vi.fn())
 const data={query:'晴天',searchSource:'bili',results:[],favorites:[],local:[],playlists:[]}
 document.body.innerHTML=book.html(data.query)
 book.init(data)
 expect($('#musicSource').value).toBe('bili')
 book.select({search:true,searchSource:'netease'})
 book.render({...data,searchSource:'netease'})
 expect($('#musicSource').value).toBe('netease')
 $('#musicSource').value='local'
 book.render({...data,status:'playing'})
 expect($('#musicSource').value).toBe('local')
})

it.each([true,false])('导入片单成功与否（%s）均允许重选同名文件',async success=>{
 document.body.innerHTML='<main data-app="cinema"></main>'
 const view=$('main'),toast=vi.fn()
 const api=vi.fn(async(method,arg)=>{
   if(arg.op==='list')return {films:[],books:[],history:[],folders:[]}
   if(!success)throw Error('片单无效')
   return {added:1}
 })
 const page=cinemaView({...ui,view,screen:view,api,toast,scene:(_,html)=>{view.innerHTML=html}},{})
 await page.open('',{room:'books'})
 const input=$('#packFile'),json='[{"title":"短片","source_url":"https://example.org/"}]'
 Object.defineProperty(input,'files',{value:[{size:json.length,text:async()=>json}]})
 Object.defineProperty(input,'value',{writable:true,value:'片单.json'})
 await input.onchange({target:input})
 expect(api).toHaveBeenCalledWith('cinema',{op:'pack',json})
 expect(toast).toHaveBeenCalledWith(expect.stringContaining(success?'已导入':'请选含'))
 expect(input.value).toBe('')
})

it('本地曲库有歌才能整列播放，点击时带上来源',()=>{
 const control=vi.fn(),book=songbook(ui,control)
 document.body.innerHTML=book.html('')
 const data={results:[],favorites:[],local:[],playlists:[]}
 book.init(data)
 $('[data-shelf="local"]').click()
 expect($('#playShelf').hidden).toBe(true)
 book.render({...data,local:[{bvid:'local:one',title:'晨雾',author:'小舟',duration:''}]})
 expect($('#playShelf').hidden).toBe(false)
 $('#playShelf').click()
 expect(control).toHaveBeenCalledWith({op:'playlist',from:'local'})
})
