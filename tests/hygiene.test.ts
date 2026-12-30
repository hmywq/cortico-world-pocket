import {expect,it} from 'vitest'
import {inspect} from '../scripts/check-hygiene.mjs'
it('拒绝临时副本、截图、日志、超大文件和模拟密钥',()=>{
 expect(inspect('assets/wallpapers/xingli.webp',Buffer.from('wrong'))).toBeTruthy()
 expect(inspect('assets/wallpapers/sushifish.webp',Buffer.from('wrong'))).toBeTruthy()
 expect(inspect('assets/wallpapers/other.webp',Buffer.from('wrong'))).toBeTruthy()
 expect(inspect('assets/home.png',Buffer.from('unapproved'))).toBe('商城预览图未经核验')
 for(const n of ['a.bak','a.log','a.tmp','tmp/photo.png','.env','screenshots/test.txt','dist/file.js'])expect(inspect(n,Buffer.alloc(0))).toBeTruthy()
 expect(inspect('src/a.ts',Buffer.from('ghp_'+'a'.repeat(35)))).toBeTruthy()
 expect(inspect('src/a.ts',Buffer.alloc(1048577,32))).toBeTruthy()
 expect(inspect('src/a.ts',Buffer.from('C:'+String.raw`\Users\tester\private`))).toBe('疑似本机绝对路径')
 expect(inspect('src/a.ts',Buffer.from('const words = 2'))).toBeUndefined()
})
