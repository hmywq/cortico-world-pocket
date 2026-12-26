import {existsSync,lstatSync,realpathSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=realpathSync(fileURLToPath(new URL('..',import.meta.url)))
const dist=join(root,'dist')
if(existsSync(dist)){
  if(lstatSync(dist).isSymbolicLink()||realpathSync(dist)!==dist)throw Error('构建目录不能是外部链接')
  rmSync(dist,{recursive:true})
}
