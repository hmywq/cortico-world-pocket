import {expect,it} from 'vitest'
import {copyFileSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {wallpaperUrls} from '../scripts/wallpapers.mjs'

it('壁纸未交接时不请求缺图，文件到位后沙盒可访问，构建内联同一份字节',()=>{
  const dir=mkdtempSync('.sandbox-art-')
  try{
    const css=readFileSync('web/themes.css','utf8')
    expect(css).toContain('url("/sushifish.webp")')
    for(const inline of [true,false]){
      const fallback=wallpaperUrls(css,inline,dir)
      expect(fallback).not.toContain('/sushifish.webp')
      expect(fallback).toContain('--fish-portrait:none')
    }
    const sample='assets/wallpapers/xingli.webp'
    copyFileSync(sample,join(dir,'sushifish.webp'))
    expect(wallpaperUrls(css,false,dir)).toContain('url("/sushifish.webp")')
    const bundled=wallpaperUrls(css,true,dir)
    expect(bundled.includes('data:image/webp;base64,'+readFileSync(sample).toString('base64'))).toBe(true)
    expect(bundled.includes('/sushifish.webp')).toBe(false)
  }finally{rmSync(dir,{recursive:true,force:true})}
})
