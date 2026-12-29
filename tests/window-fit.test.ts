import {it,expect} from 'vitest'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'

it.runIf(process.platform==='win32')('直接跑外壳的 C# 排版，混合缩放、负坐标、任务栏偏移和旧窗口位置均可见',()=>{
  const result=execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',`
    $ErrorActionPreference='Stop'
    Add-Type -Path ./integrations/windows/WindowFit.cs -ReferencedAssemblies System.Drawing.Primitives
    $cases=0
    foreach ($a in @([Drawing.Rectangle]::new(-1920,-200,1920,1040),[Drawing.Rectangle]::new(32,48,1230,620),[Drawing.Rectangle]::new(1280,0,800,560))){
      foreach ($dpi in 96,120,144,192){
        foreach ($size in @([Drawing.Size]::new(400,736),[Drawing.Size]::new(640,396),[Drawing.Size]::new(960,576))){
          foreach ($pos in @([Drawing.Point]::new(-32000,-8000),[Drawing.Point]::new(99999,3000),$a.Location)){
            $fit=[WindowFit]::SizeFor($a,$size.Width,$size.Height,$dpi)
            $rect=[WindowFit]::Place($a,$pos,$fit)
            $fold=[WindowFit]::Fold($a,$rect,$dpi)
            if (!$a.Contains($rect) -or !$a.Contains($fold) -or $rect.Width -lt 300 -or ($fold.Left -ne $a.Left -and $fold.Right -ne $a.Right)){throw 'out of bounds'}
            $cases++
          }
        }
      }
    }
    if(([WindowFit]::SizeFor([Drawing.Rectangle]::new(0,0,2000,1600),400,736,144)).Width -ne 600){throw 'wrong scaling'}
    $cases`],{encoding:'utf8'})
  expect(result.trim()).toBe('108')
})
it('抖音延迟出现登录墙时，暂停取帧、收藏和页面操作',async()=>{
 const dom=new JSDOM('<body></body>',{runScripts:'outside-only',url:'https://www.douyin.com/video/123'})
 try{
   const inspect=dom.window.eval(readFileSync('integrations/windows/edge.js','utf8')) as (arg:object)=>Promise<unknown>
   expect(await inspect({kind:'media'})).toBeNull()
   dom.window.document.body.innerText='登录后才能继续观看'
   for(const kind of ['media','bookmark','swipe'])expect(await inspect({kind})).toMatchObject({notice:expect.stringMatching(/验证/)})
 }finally{dom.window.close()}
})
