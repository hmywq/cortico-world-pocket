import {createHash} from 'node:crypto'
import {registerHooks} from 'node:module'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const seed:Record<string,string>={
 'CONSTITUTION.md':'# Who I am\n\n说话坦率，留心主人的感受。遇到拿不准的事，先查清楚。\n\n## 约定\n需要安静时，把提醒留在桌角。',
 'PARTNER.md':'# Partner\n\n主人喜欢清晨的薄雾，也喜欢在夜里听雨。\n讲解时先说结论，再给例子。',
 'handoffs/星图计划.md':'# 星图计划 · 第二晚\n\n昨晚已经标好了北斗七星。下次从斗柄出发，一起找牧夫座。\n\n## 还没做完\n等云散了，拍一张月亮。\n把最亮的那颗星画在手账上。\n\n## 约好\n别忘了带热茶。',
 'log/12月26日.md':'窗外刚亮，桌边多了一杯热茶。\n\n一起把上周的错题又过了一遍。',
 '记忆/书架.md':'窗边第二层，放着那本没读完的星空图鉴。',
 'handoffs/周末手账.md':'周六整理错题，下次接着看微积分。'
}
const revision=(s:string)=>createHash('sha256').update(s).digest('hex')
type Invoke=(method:string,args:unknown[])=>Promise<unknown>
export async function workspace(local:string,source?:string):Promise<Invoke>{
  if(source){
    // Only load the installed implementation. All writes go to a fresh fixture under the lab.
    const hooks=registerHooks({resolve(specifier,ctx,next){
      return next(specifier,specifier.startsWith('cortico/')?{...ctx,parentURL:import.meta.url}:ctx)
    }})
    try{
      const from=(file:string)=>import(pathToFileURL(join(source,'persona',file)).href)
      const {GitWorkspaceMemory}=await from('memory.ts')
      const {workspaceInvoke}=await from('webUiSurface.ts')
      const memory=new GitWorkspaceMemory({memoryDir:join(local,'gitmem')})
      memory.seed(Object.entries(seed))
      memory.git.init()
      const invoke=workspaceInvoke(memory,'zh')
      return (method,args)=>invoke('workspace',method,args)
    }finally{hooks.deregister()}
  }
  const journal=new Map(Object.entries(seed))
  return async(method,args)=>{
    if(method==='tree')return {nodes:Array.from(journal.keys(),path=>({type:'file',path}))}
    const path=String(args[0]),body=journal.get(path)
    if(method==='read'&&body!==undefined)return {path,content:body,revision:revision(body)}
    if(!['write','remove'].includes(method))throw Error('未知请求')
    if(body===undefined||revision(body)!==args[method==='write'?2:1])return {ok:false,conflict:true}
    if(method==='remove')journal.delete(path)
    else journal.set(path,String(args[1]))
    return {ok:true,result:'模拟变更，未提交',revision:method==='write'?revision(String(args[1])):''}
  }
}
