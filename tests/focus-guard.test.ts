import {it,expect} from 'vitest'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import type {WorldHost} from 'cortico/core/types.ts'
import {PocketWorld} from '../src/index.ts'

it.runIf(process.platform==='win32')('真实 C# 策略识别无边框、多屏、演示和工作，忙完不自行弹出',()=>{
  const checks=execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',`
    $ErrorActionPreference='Stop'
    Add-Type -Path ./integrations/windows/FocusGuard.cs
    function Confirm-Policy($ok,$msg){if(!$ok){throw $msg}}
    Confirm-Policy ([FocusGuard]::Covers(-1920,-20,0,1060,-1920,-20,0,1060)) 'borderless'
    Confirm-Policy (![FocusGuard]::Covers(0,0,1920,1032,0,0,1920,1080)) 'taskbar'
    foreach($mode in 1,2,4,6,7){Confirm-Policy ([FocusGuard]::Classify($mode,$false,$false,90000) -eq 'busy') 'shell'}
    Confirm-Policy ([FocusGuard]::Classify(3,$false,$false,90000) -eq 'game') 'D3D'
    Confirm-Policy ([FocusGuard]::Classify(5,$true,$true,90000) -eq 'game') 'borderless'
    Confirm-Policy ([FocusGuard]::Classify(5,$false,$true,8000) -eq 'work') 'active'
    Confirm-Policy ([FocusGuard]::Classify(5,$false,$true,90000) -eq 'clear') 'idle'
    Confirm-Policy ([FocusGuard]::Classify(5,$false,$false,0) -eq 'clear') 'pet'
    Confirm-Policy ([FocusGuard]::Classify(0,$false,$false,0) -eq 'unknown') 'fail safe'
    $gate=[FocusGuard]::new()
    $gate.Observe('work')
    Confirm-Policy ($gate.Quiet -and $gate.HandleAllowed) 'quiet edge'
    $gate.Observe('game')
    Confirm-Policy ($gate.Quiet -and !$gate.HandleAllowed) 'no game overlay'
    $gate.Observe('clear')
    Confirm-Policy ($gate.Quiet -and $gate.HandleAllowed) 'no delayed popup'
    $gate.TakeOver()
    Confirm-Policy (!$gate.Quiet) 'manual'
    $gate.Observe('work')
    $gate.Enabled=$false
    Confirm-Policy (!$gate.Quiet) 'opt out'
    Add-Type -AssemblyName System.Windows.Forms
    $f=[System.Windows.Forms.Form]::new()
    try{
      $f.FormBorderStyle='None'
      $f.StartPosition='Manual'
      $f.Bounds=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      Confirm-Policy ([FocusGuard]::Inspect($f.Handle,5,80000) -eq 'game') 'native monitor'
      $f.Size=[Drawing.Size]::new(480,320)
      Confirm-Policy ([FocusGuard]::Inspect($f.Handle,5,1000) -eq 'work') 'native window'
      Confirm-Policy ([FocusGuard]::Inspect($f.Handle,5,30000) -eq 'clear') 'native idle'
      Confirm-Policy (!$f.Visible) 'probe must not activate a window'
    }finally{$f.Dispose()}
    [FocusGuard]::Read()
  `],{encoding:'utf8'})
  expect(checks.trim()).toMatch(/^(game|busy|clear|work|unknown)$/)
})

it('专注保护默认开启、可保存、模型无法关闭',async()=>{
  const dir=mkdtempSync('.sandbox-guard-')
  const create=()=>new PocketWorld({dataDir:dir,botDir:dir,cfg:{enabled:true,consoleUrl:''}})
  let world=create()
  try{
    await world.start({} as WorldHost)
    expect(await world.panel('state')).toMatchObject({focusGuard:{enabled:true}})
    await expect(world.panel('focusGuard',{enabled:'false'})).rejects.toThrow()
    expect(await world.panel('focusGuard',{enabled:false})).toMatchObject({enabled:false})
    await world.stop()
    world=create()
    await world.start({} as WorldHost)
    expect(await world.panel('state')).toMatchObject({focusGuard:{enabled:false}})
    const reply=await world.tools()[0].handler({op:'focusGuard',args:{enabled:true}},{signal:new AbortController().signal} as never)
    expect(reply).toMatchObject({failed:true})
  }finally{await world.stop();rmSync(dir,{recursive:true,force:true})}
})
