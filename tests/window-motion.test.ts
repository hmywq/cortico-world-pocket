import {expect,it} from 'vitest'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'

it.runIf(process.platform==='win32')('原生贴边轨迹连续、可反转、支持负坐标和关闭动画',()=>{
  const out=execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',`
    $ErrorActionPreference='Stop'
    Add-Type -Path ./integrations/windows/WindowMotion.cs -ReferencedAssemblies System.Drawing.Primitives
    $m=[WindowMotion]::new()
    $m.Start(0,1,276)
    $last=0
    foreach($i in 0..18){
      $k=$m.At(16*$i)
      if($k -lt $last -or $k -gt 1){throw 'overshoot'}
      $last=$k
    }
    if($last -ne 1 -or $m.At(138) -lt .8){throw 'curve'}
    $half=$m.At(64)
    $m.Start($half,0,212)
    if($m.At(0) -ne $half -or $m.At(96) -ge $half -or $m.At(212) -ne 0){throw 'reverse'}
    $m.Start(0,1,0)
    if($m.At(0) -ne 1){throw 'reduced motion'}
    $a=[Drawing.Rectangle]::new(-1920,256,22,64)
    $b=[Drawing.Rectangle]::new(-1490,70,400,736)
    foreach($i in 0..20){
      $box=[WindowMotion]::Between($a,$b,$i/20.0)
      if($box.Width -lt 22 -or $box.Width -gt 400 -or $box.Left -lt -1920 -or $box.Right -gt 0){throw 'bad frame'}
    }
    if([WindowMotion]::Between($a,$b,0) -ne $a -or [WindowMotion]::Between($a,$b,1) -ne $b){throw 'dock'}
    'motion-ok'
  `],{encoding:'utf8'})
  expect(out.trim()).toBe('motion-ok')
})

it.runIf(process.platform==='win32')('真实 WinForms 拉耳按应用动画开关探头、缩回，不随系统菜单开关瞬移',()=>{
  const tmp=mkdtempSync('.sandbox-handle-')
  try{
    const exe=join(process.cwd(),tmp,'HandleProbe.exe')
    const compiler=join(process.env.windir!,'Microsoft.NET','Framework64','v4.0.30319','csc.exe')
    execFileSync(compiler,['/nologo','/target:exe','/platform:x64','/codepage:65001','/r:System.Drawing.dll',
      '/r:System.Windows.Forms.dll','/r:Accessibility.dll','/r:System.Web.Extensions.dll','/out:'+exe,
      join('tests','HandleProbe.cs'),join('integrations','windows','WindowMotion.cs'),
      join('integrations','windows','DockHandle.cs')],{windowsHide:true,stdio:'inherit'})
    const out=execFileSync(exe,[],{windowsHide:true,encoding:'utf8',timeout:7000}).trim()
    if(out==='reduced')return
    const moves=out.split(/\r?\n/).map(row=>JSON.parse(row))
    expect(moves.map(m=>m.kind)).toEqual(['peek','retract'])
    expect(moves.map(m=>m.path.at(-1)[1])).toEqual([34,22])
    for(const m of moves)expect(m.frames).toBeGreaterThan(1)
  }finally{rmSync(tmp,{recursive:true,force:true})}
})
