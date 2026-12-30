import {connect} from 'node:net'
import {expect,it,vi} from 'vitest'
import {PublicClient,validatePublicUrl} from '../src/surf/network.ts'
import {createBrowserProxy} from '../src/surf/browser-proxy.ts'

it('保留后缀在解析前同步拒绝，按完整域名标签匹配',()=>{
  for(const host of ['invalid','pocket.invalid','POCKET.InVaLiD.','a.b.invalid','pocket.invalid..']){
    expect(()=>validatePublicUrl('https://'+host+'/music')).toThrow(expect.objectContaining({kind:'address_denied'}))
  }
  for(const host of ['invalid.example.org','notinvalid.example.org','m701.music.126.net']){
    expect(validatePublicUrl('https://'+host).hostname).toBe(host)
  }
})

function tunnel(port:number,host:string){
  return new Promise<string>((resolve,reject)=>{
    const socket=connect(port,'127.0.0.1',()=>{
      socket.write('CONNECT '+host+':443 HTTP/1.1\r\nHost: '+host+':443\r\n\r\n')
    })
    let reply=''
    socket.setTimeout(1000,()=>socket.destroy(Error('代理没有及时关闭')))
    socket.on('data',chunk=>{reply+=chunk})
    socket.once('error',reject)
    socket.once('end',()=>resolve(reply))
  })
}

it('播放器三个并发 CONNECT 均拒绝并关闭，DNS 调用为零',async()=>{
  const lookup=vi.fn(async()=>[])
  const op=new PublicClient(lookup).operation({requestTimeoutMs:2000,maxDownloadBytes:0})
  const proxy=await createBrowserProxy(op)
  try{
    const port=Number(new URL(proxy.server).port)
    const replies=await Promise.all(['pocket.invalid','POCKET.INVALID.','a.pocket.invalid'].map(host=>tunnel(port,host)))
    expect(lookup).not.toHaveBeenCalled()
    for(const reply of replies)expect(reply).toMatch(/^HTTP\/1\.1 403 Forbidden\r\n[\s\S]*Connection: close\r\n[\s\S]*\r\n$/)
  }finally{op.close();await proxy.close()}
})
