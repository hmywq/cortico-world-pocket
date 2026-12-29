import {z} from 'zod'
import {PublicClient,validatePublicUrl} from './surf/network.ts'
import {createBrowserProxy} from './surf/browser-proxy.ts'
import type {Shot} from './player.ts'

const number=z.number().int().min(1).max(999999)
const bare=<T extends string>(kind:T)=>z.strictObject({kind:z.literal(kind)})
const actions=z.union([
  z.strictObject({kind:z.literal('go'),url:z.string().min(1).max(4096)}),
  z.strictObject({kind:z.literal('type'),id:number,q:z.string().trim().min(1).max(100).regex(/^[^\p{Cc}]+$/u),submit:z.boolean().default(true)}),
  z.strictObject({kind:z.literal('tap'),id:number}),
  z.strictObject({kind:z.literal('swipe'),direction:z.enum(['up','down']).default('down')}),
  z.strictObject({kind:z.literal('wide'),on:z.boolean()}),
  bare('snapshot'),bare('back'),bare('leave')
])
export const edgeOps=new Set(['go','type','tap','swipe','snapshot','wide','back','leave'])
export function destination(input:string){
  const url=validatePublicUrl(input==='bili'?'https://m.bilibili.com/':input==='douyin'?'https://www.douyin.com/':input)
  if(url.port||/(^|\.)(?:passport|pay|account|mail|message|security|wallet)\./i.test(url.hostname)
    ||/\/(?:logout|signout|oauth|payment|checkout|purchase|delete|unsubscribe|settings|orders?|user|profile|inbox|messages?|account|wallet|billing)(?:\/|\?|$)/i.test(url.href)||[...url.searchParams.keys()].some(k=>/^(?:token|access_token|secret|session|password|auth|api_key)$/i.test(k)))
    throw Error('只支持公开阅读和播放')
  return url.href
}
// Saved custom links never contain credentials, private origins, or signed API parameters.
export function publicLink(input:string){
  const raw=input.trim()
  if(!/^https:\/\//i.test(raw)||/[\\\s\p{Cc}]/u.test(raw))throw Error('请输入公开 HTTPS 网址')
  const url=new URL(destination(raw))
  for(const [key,value] of url.searchParams){
    if(/(?:key$|token|session|auth|password|passcode|secret|signature|cookie|credential|bearer|jwt|^sign$|^sid$|^pwd$)/i.test(key)
       ||/^(?:bearer\s|sk-|ghp_|github_pat_)/i.test(value))throw Error('请移除链接中的凭据')
  }
  if(/(?:^|\/)(?:sk-|ghp_|github_pat_)[\w-]+/i.test(decodeURIComponent(url.pathname))||/[?=&]/.test(url.hash))throw Error('请移除链接中的私有参数')
  return url.href
}
export function edgeAction(input:unknown){
  const parsed=actions.safeParse(input)
  if(!parsed.success)throw Error('请检查网页动作、编号或搜词')
  const a=parsed.data
  if(a.kind==='go')a.url=destination(a.url)
  return a
}
export const mediaSchema=z.object({bvid:z.string().regex(/^BV[a-zA-Z0-9]{10}$/).or(z.literal('')),page:z.number().int().positive(),
  seconds:z.number().nonnegative(),duration:z.number().nonnegative(),frames:z.number().int().nonnegative(),
  title:z.string().max(120),paused:z.boolean(),ended:z.boolean(),wide:z.boolean(),browser:z.number().int()})
export type Media=z.infer<typeof mediaSchema>
export const edgeView=z.object({title:z.string().max(120).optional(),site:z.string().max(255).optional(),wide:z.boolean().optional(),
  notice:z.string().max(100).optional(),elements:z.array(z.tuple([number,z.string().max(12),z.string().max(60)])).max(18).optional()})
export function decodeShot(value:unknown,max=120000):Shot{
  const s=z.object({seconds:z.number().nonnegative(),jpeg:z.string().max(1800000)}).parse(value)
  const jpeg=Buffer.from(s.jpeg,'base64')
  if(jpeg.length<256||jpeg.length>max||jpeg[0]!==255||jpeg[1]!==216)throw Error('当前画面不可用')
  return {jpeg,seconds:s.seconds,source:'player'}
}

// Per-window, loopback-only. Chromium cannot choose the DNS answer or bypass the proxy for local names.
export async function networkGuard(){
  const op=new PublicClient().operation({requestTimeoutMs:86400000,maxDownloadBytes:0})
  try{
    const proxy=await createBrowserProxy(op)
    return {server:proxy.server,close:async()=>{op.close();await proxy.close()}}
  }catch(e){op.close();throw e}
}
