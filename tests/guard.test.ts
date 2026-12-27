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

  it('手机入口退出历史名单后执行 400 行硬上限',()=>{
    expect(Object.hasOwn(LEGACY_LIMITS,'src/index.ts')).toBe(false)
    expect(inspectLines('src/index.ts',makeLines(400))).toBeNull()
    expect(inspectLines('src/index.ts',makeLines(401))?.limit).toBe(400)
  })

  it('历史热点文件实行只降不增棘轮，多涨一行立即拦截',()=>{
    const path='web/phone.js'
    const cap=LEGACY_LIMITS[path]
    expect(inspectLines(path,makeLines(cap))).toBeNull()
    expect(inspectLines(path,makeLines(cap-20))).toBeNull()
    const grown=inspectLines(path,makeLines(cap+1))
    expect(grown).not.toBeNull()
    expect(grown?.reason).toContain('历史热点棘轮上限')
  })
})
