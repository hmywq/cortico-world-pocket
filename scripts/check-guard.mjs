import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {extname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const SOURCE_LINE_LIMIT=400
export const TEST_LINE_LIMIT=500
export const WARN_LINE_THRESHOLD=300

// 历史已超 400 行的热点文件：实行「只降不增」棘轮，减到 400 行以下后从本表移除
export const LEGACY_LIMITS=Object.freeze({
  'src/index.ts':808,
  'web/phone.js':531,
  'web/phone.css':446,
  'src/surf/bili.ts':421,
  'web/stickers.js':419,
})

const SOURCE_PREFIXES=['src/','web/','integrations/','sandbox/','scripts/']
const CODE_EXTS=new Set(['.ts','.tsx','.js','.mjs','.cjs','.css','.cs'])
const SYNTAX_EXTS=new Set(['.js','.mjs','.cjs'])

export function countLines(text){
  if(!text)return 0
  return text.replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n').length
}

export function getLineLimit(relPath){
  const norm=relPath.replace(/\\/g,'/')
  if(!CODE_EXTS.has(extname(norm).toLowerCase()))return null
  if(Object.prototype.hasOwnProperty.call(LEGACY_LIMITS,norm))return LEGACY_LIMITS[norm]
  if(norm.startsWith('tests/'))return TEST_LINE_LIMIT
  if(SOURCE_PREFIXES.some(p=>norm.startsWith(p)))return SOURCE_LINE_LIMIT
  return null
}

export function inspectLines(relPath,text){
  const norm=relPath.replace(/\\/g,'/')
  const limit=getLineLimit(norm)
  if(limit===null)return null
  const lines=countLines(text)
  if(lines<=limit)return null
  const isLegacy=Object.prototype.hasOwnProperty.call(LEGACY_LIMITS,norm)
  return {
    path:norm,
    lines,
    limit,
    reason:isLegacy
      ? `超过历史热点棘轮上限（${lines} > ${limit} 行），请拆分独立子模块而非继续堆叠`
      : `超过单文件行数上限（${lines} > ${limit} 行），请拆分模块保持低上下文成本`,
  }
}

function listCandidateFiles(git){
  const tracked=git('ls-files','-z','--cached').toString().split('\0').filter(Boolean)
  const staged=git('diff','--cached','--name-only','--diff-filter=ACMR','-z').toString().split('\0').filter(Boolean)
  const untracked=git('ls-files','-z','--others','--exclude-standard').toString().split('\0').filter(Boolean)
  return [...new Set([...tracked,...staged,...untracked])].sort()
}

function printReport(git,rows){
  console.log('\n=== 代码体检报告（热点与行数分布）===')
  console.log('\n[1] 历史超限热点棘轮（只许降、不许涨）:')
  for(const [path,cap] of Object.entries(LEGACY_LIMITS)){
    const cur=rows.find(r=>r.path===path)?.lines??0
    const tag=cur<=SOURCE_LINE_LIMIT?'可移除出历史表':'待拆减'
    console.log(`  ${String(cur).padStart(4)} / ${cap}  ${path}  (${tag})`)
  }
  const near=rows.filter(r=>!Object.prototype.hasOwnProperty.call(LEGACY_LIMITS,r.path)&&r.lines>=WARN_LINE_THRESHOLD)
  console.log(`\n[2] 接近上限预警（>= ${WARN_LINE_THRESHOLD} 行）:`)
  if(!near.length)console.log('  无')
  else for(const r of near)console.log(`  ${String(r.lines).padStart(4)} / ${r.limit}  ${r.path}`)
  const log=git('log','--name-only','--pretty=format:').toString().split(/\r?\n/).filter(Boolean)
  const counts=new Map()
  for(const f of log)counts.set(f,(counts.get(f)||0)+1)
  const top=[...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,10)
  console.log('\n[3] 历史修改最频繁的前 10 个热点文件:')
  for(const [f,n] of top)console.log(`  ${String(n).padStart(3)}x  ${f}`)
}

function main(){
  const reportMode=process.argv.includes('--report')
  const git=(...args)=>execFileSync('git',args,{maxBuffer:8*1024*1024})
  const files=listCandidateFiles(git)
  const failures=[]
  const rows=[]
  let checkedCode=0
  let checkedSyntax=0
  for(const rel of files){
    if(!existsSync(rel))continue
    const limit=getLineLimit(rel)
    if(limit!==null){
      const text=readFileSync(rel,'utf8')
      const lines=countLines(text)
      rows.push({path:rel,lines,limit})
      checkedCode++
      const issue=inspectLines(rel,text)
      if(issue)failures.push(`${issue.path}: ${issue.reason}`)
    }
    if(SYNTAX_EXTS.has(extname(rel).toLowerCase())&&SOURCE_PREFIXES.some(p=>rel.startsWith(p))){
      checkedSyntax++
      try{execFileSync(process.execPath,['--check',rel],{stdio:'pipe'})}
      catch(err){
        const msg=String(err?.stderr||err?.message||'语法错误').trim().split(/\r?\n/).slice(0,3).join(' | ')
        failures.push(`${rel}: JS 语法检查失败 (${msg})`)
      }
    }
  }
  const shrinkReady=Object.entries(LEGACY_LIMITS)
    .filter(([path])=>(rows.find(r=>r.path===path)?.lines??9999)<=SOURCE_LINE_LIMIT)
    .map(([path])=>path)
  if(reportMode)printReport(git,rows.sort((a,b)=>b.lines-a.lines))
  if(failures.length){
    for(const f of failures)console.error('安检门拦截 · '+f)
    process.exitCode=1
    return
  }
  const tip=shrinkReady.length?`（可从历史白名单移除：${shrinkReady.join(', ')}）`:''
  console.log(`代码安检门通过 · 行数校验 ${checkedCode} 文件，语法校验 ${checkedSyntax} 文件，拦截 0 项${tip}`)
}

if(resolve(process.argv[1])===fileURLToPath(import.meta.url))main()
