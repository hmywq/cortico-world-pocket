import {execFileSync} from 'node:child_process'
import {existsSync,lstatSync,readdirSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
// Each reviewed public art asset is bound to its path and exact bytes.
const approvedArt=new Map([
 ['assets/wallpapers/xingli.webp','d5986864134cfc4a4839b9d7de28758e83fb32ef88b7c9c7fbe4b472a10ca801'],
 ['assets/wallpapers/sushifish.webp','f68a50a5657c9f1dbebcce485a140dd446d20618fb20a663e26f9edd13d17a92'],
 ['assets/home.png','814053a9e66f0a0073a53f3dfab398a630f22dcb0d8a16809124ba8bdbd18796'],
 ['assets/night.png','2153be7f004638495fb5bf0ca82870c5acfbeebcbc0b82308b3816fb9adf78a0'],
 ['assets/album.png','83cec2210d15781537a5794ff5fde5e99091017ba34c5a9077c2e43dbeb84293']
])
const forbidden=/(^|\/)(?:node_modules|dist|coverage|profiles?|cookies?|test-results|artifacts|\.sandbox|\.cache|\.tmp|\.env[^/]*|\.DS_Store|Thumbs\.db)(?:\/|$)|(?:~|\.(?:bak\d*|tmp|temp|orig|rej|log|sqlite\w*|db|pem|p12|key|patch|zip|tgz|png|jpe?g|gif|webp|bmp|webm|mp4))$|(?:截图|screenshot|屏幕快照)/i
const secret=/(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[\w]{25,}|github_pat_[\w]{28,}|\bsk-[A-Za-z0-9_-]{22,}|\bAKIA[A-Z\d]{16}|\b(?:password|api[_-]?key|secret|access[_-]?token|cookie|authorization)\s*["']?\s*[:=]\s*["'][^"'\r\n]{12,}["']|\bBearer\s+[\w.-]{20,}|\bSESSDATA=[^;\s]{8,})/i
export function inspect(name,bytes){
 if(approvedArt.has(name))return createHash('sha256').update(bytes).digest('hex')===approvedArt.get(name)?undefined:'商城预览图未经核验'
 if(forbidden.test(name))return '禁止入库的名称'
 if(bytes.length>1024*1024)return '超过 1 MiB'
 if(bytes.includes(0))return '二进制文件'
 if(/\b[A-Z]:[\\/](?:Users|Documents and Settings|[\u3400-\u9fff]|[\w-]+(?:[\\/]|-Coopanion))|\/(?:Users|home)\/[a-z0-9_-]+\//i.test(bytes.toString('utf8')))return '疑似本机绝对路径'
 if(secret.test(bytes.toString('utf8')))return '疑似凭据'
 if(/^(?:src|integrations|web)\//.test(name)&&/\.(?:screenshot|capturePage|getDisplayMedia)\s*\(|(?:from|import\()\s*['"](?:puppeteer|playwright)/.test(bytes.toString()))return '不允许引入画面捕获'
}
function main(){
 const git=(...args)=>execFileSync('git',args,{maxBuffer:8*1024*1024})
 const files=new Set(git('ls-files','-z','--cached').toString().split('\0').filter(Boolean))
 function walk(dir=''){
  for(const d of readdirSync(dir||'.',{withFileTypes:true})){
    const name=dir?dir+'/'+d.name:d.name
    if(!dir&&['.git','node_modules','dist','coverage','.sandbox'].includes(name)&&!d.isSymbolicLink())continue
    if(d.isDirectory())walk(name)
    else files.add(name)
  }
 }
 walk()
 const failures=[]
 let total=0
 for(const name of files){
  if(!existsSync(name)){failures.push([name,'已跟踪文件缺失']);continue}
  const f=lstatSync(name)
  const problem=f.isSymbolicLink()?'符号链接':f.size>1024*1024?'超过 1 MiB':inspect(name,readFileSync(name))
  if(problem)failures.push([name,problem])
  total+=f.size
 }
 const staged=git('diff','--cached','--name-only','--diff-filter=ACMR','-z').toString().split('\0').filter(Boolean)
 for(const path of staged){
   const reason=Number(git('cat-file','-s',':'+path))>1024*1024?'超过 1 MiB':inspect(path,git('show',':'+path))
   if(reason)failures.push([path,'暂存区 '+reason])
 }
 if(failures.length){for(const pair of failures)console.error(...pair);process.exitCode=1}
 else console.log('仓库卫生检查通过 · '+files.size+' 文件，'+total+' 字节，暂存区复核 '+staged.length+' 项，异常 0')
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url))main()
