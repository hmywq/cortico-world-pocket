import {existsSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const source=fileURLToPath(new URL('../assets/wallpapers/',import.meta.url))
// Only the two named portraits are build inputs. Never enumerate the art directory.
export function wallpaperUrls(css,inline,dir=source){
  return css.replace(/url\("\/(xingli|sushifish)\.webp"\)/g,(url,name)=>{
    const path=join(dir,name+'.webp')
    if(name==='sushifish'&&!existsSync(path))return 'none'
    return inline?'url("data:image/webp;base64,'+readFileSync(path).toString('base64')+'")':url
  })
}
