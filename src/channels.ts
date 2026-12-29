// Public Bilibili IDs only. A guest challenge never triggers repeated search requests.
export const channels=[
  {label:'风景',bvid:'BV1gk4y1n7dy',title:'高清风景竖屏'},
  {label:'熊猫',bvid:'BV1tx1Zz6Eta',title:'乐宝雪中玩耍'},
  {label:'山野',bvid:'BV1Rg4y1t7qu',title:'山野溪水心自静'},
  {label:'萌宠',bvid:'BV1Nm2KzbEFm',title:'小书包与妈妈'},
  {label:'自然',bvid:'BV1ga4y137BP',title:'自然风光竖屏'}
]
export function picks(q=''){
  const clips=channels.map(({bvid,title})=>({bvid,title}))
  const start=channels.findIndex(c=>q.includes(c.label))
  return start>0?[...clips.slice(start),...clips.slice(0,start)]:clips
}
