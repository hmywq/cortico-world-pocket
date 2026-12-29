import {describe,expect,it} from 'vitest'
import {LEGACY_LIMITS,SOURCE_LINE_LIMIT,TEST_LINE_LIMIT,countLines,inspectLines} from '../scripts/check-guard.mjs'

function makeLines(n:number){
  return Array.from({length:n},(_,i)=>`const line${i}=${i}`).join('\n')+'\n'
}

describe('代码安检门（行数上限与历史热点棘轮）',()=>{
  it('正确统计 LF 与 CRLF 行数',()=>{
    expect(countLines('')).toBe(0)
    expect(countLines('a\nb\n')).toBe(2)
    expect(countLines('a\r\nb\r\nc')).toBe(3)
  })

  it('拦截超出 400 行的新源码文件并放行合规文件',()=>{
    expect(inspectLines('src/new-feature.ts',makeLines(SOURCE_LINE_LIMIT))).toBeNull()
    const over=inspectLines('src/new-feature.ts',makeLines(SOURCE_LINE_LIMIT+1))
    expect(over).not.toBeNull()
    expect(over?.reason).toContain('超过单文件行数上限')
  })

  it('测试文件允许至 500 行，超过即拦截',()=>{
    expect(inspectLines('tests/sample.test.ts',makeLines(TEST_LINE_LIMIT))).toBeNull()
    expect(inspectLines('tests/sample.test.ts',makeLines(TEST_LINE_LIMIT+1))).not.toBeNull()
  })

  it('拆出的模块使用 Windows 路径和 CRLF 时也在第 401 行拦截',()=>{
    const ok=makeLines(400).replaceAll('\n','\r\n')
    for(const path of ['src/surf/bili-subtitles.ts','web/browser.js','web/qq.js','web/sticker-image.js','web/life.css']){
      const win=path.replaceAll('/','\\')
      expect(inspectLines(win,ok)).toBeNull()
      expect(inspectLines(win,ok+'x')).toMatchObject({path,lines:401,limit:400})
    }
  })

  it('历史名单为空，原热点文件统一执行 400 行硬上限',()=>{
    expect(LEGACY_LIMITS).toEqual({})
    expect(Object.isFrozen(LEGACY_LIMITS)).toBe(true)
    for(const path of ['src/index.ts','web/phone.js','web/phone.css','src/surf/bili.ts','web/stickers.js']){
      expect(inspectLines(path,makeLines(400))).toBeNull()
      expect(inspectLines(path,makeLines(401))?.limit).toBe(400)
    }
  })
})
