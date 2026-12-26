# 口袋手机协议 3 · M4-B

World ID 为 `pocket`。唯一模型工具是 `pocket_use`，名称遵守 API 6 的前缀约定。声明固定为 `{op, app?, args?}`。切页、装卸应用和手机名称只改变回执或界面。根目录 ENV_PROMPT.md 为静态提示，环境变量表始终为空。部署有覆盖提示时应同步核对旧工具名。缓存命中率由上游计量。

## 使用顺序

1. `{"op":"state"}` 在收起时仅返回 `{"ok":true,"phase":"rest"}`。
2. `{"op":"open"}` 展开桌面，只列已安装的应用。示例有 clock、notes、browser、memory 和 about。
3. `{"op":"open","app":"notes"}` 只给便签版本和本屏动作。调用动作的参数放在 args 下。内置动作允许省略 app，显式指定时必须匹配。扩展动作须指定 app。
4. `{"op":"close"}` 一并关闭手机和播放窗。失败文本仍为 JSON，工具标记 failed。

| 应用 | op | args 与效果 |
|---|---|---|
| clock | alarms | 可选 offset，返回原生闹钟及落盘核对标记。设置和取消仍用原生闹钟 |
| notes | notes | q 查找、archived 看归档、id 读单条、offset 翻页 |
| notes | save | text、rev、requestId，修改带 id，可附 category、tags、pinned |
| browser | go / snapshot / back / leave | go 带 url，支持 bili、douyin 或公开网址。快照只列当前可见编号，返回后用新编号。leave 释放网页 |
| browser | type / swipe / tap | type 传搜索框 id、q 和可选 submit。swipe 传 direction，默认 down。tap 传 id，允许公开链接、视频和搜索框 |
| browser | page | url 初读，mode 选 auto、text 或 visual。pageRef 搭配 linkId 打开 L 编号，搭配 cursor 续读，搭配 page 翻 PDF 或视觉页 |
| browser | search / bili | q 搜索。search 可选 sources 数组，含 bili、tieba、moegirl、baike、nbnhhsh。bili 可带页码 page |
| browser | info / comments / subtitles | bvid、aid 或视频链接 url。字幕可指定 cid 或 p。评论 sort 选 hot、time，指定 rpid 或 root 看楼中楼。续读保留原参数，附 cursor，去掉 page |
| browser | wide / play / watch / cowatch | wide 用 on 布尔值切换横竖屏。play 带 bvid 和可选 page 打开独立播放器。watch 单看当前帧。cowatch 用 on 开关主动陪看 |
| memory | open | 提醒沿用原生记忆工具。模型拿不到面板正文和确认凭证 |
| about | rename | name 为 1～32 个字符，示例「星海 Pro」 |

```json
{"op":"save","args":{"text":"复习积分","rev":0,"requestId":"note-001","tags":["学习"]}}
{"op":"bili","args":{"q":"冬季星空"}}
{"op":"rename","app":"about","args":{"name":"星海 Pro"}}
```

便签版本冲突后刷新。同次重试沿用相同请求编号和内容。SQLite 事务保存历史、版本与回执，归档排除置顶，最近一次归档可撤销。设备名称只写同库独立表，不占用便签版本。普通回执按加权估算限 200，阅读和单次陪看限 800。网页编号快照限 600。模型拿到短编号和续读游标，完整链接留在面板。公开图像通过工具附件返回。文字续读不重复附图。

## 播放与隐私

主动陪看默认关闭。启动后先核对播放进度，再按 18～24.5 秒的目标间隔取新帧。跳转可提前，错误后退避。每张 JPEG 最多 120000 字节。只采视频区域，平淡画面允许安静，结束时最多发一次收尾提示。播放暂停、关闭或回到安静模式会清空待发缓冲，已由宿主接收的附件遵循宿主留存规则。跨进程宿主使用带附件的即时事件，同进程使用可取消的延迟事件。

网页与手机壳使用不同的 WebView2 环境。只在手机网页中手动登录，匿名阅读和截图预览不继承登录态。抖音等站点可能要求验证或停用访问，此时停止操作。遇到没有可读字幕的影片不猜内容。

## 接入 Phone App SDK

可信的同进程适配器在启动时取得 `PocketWorld` 实例，使用 `world.apps`。外部独立进程可用已接线的工具名映射，不能直接跨进程传函数。注册在停用时释放，重新启动后按需重挂。两条路径均无需添加模型工具。

**轻量演出** 只需调用 `world.apps.link('your_tool','notes')` 将工具名映射到已安装的应用。返回函数用于解绑。也可由本地事件订阅调用 `world.apps.present('notes','preview')`。onRunPhase 只取新增的工具名，外部映射用微任务交付演出，不等待窗口渲染、执行原动作或调用模型，不推送工具回执。事件只说明动作发生，不能充当发信成功证明。

**标准应用** 使用受限的图标和纯文本界面。最多六个动作，声明 input 时参数为 `args.q`，其余动作不接收参数。run 处理动作，render 必须只读，支持 AbortSignal。扩展自行处理授权，不把私密材料填入模型可见的渲染结果。

```ts
import {slots} from './src/apps.ts'
let selected = '未选择'
const remove = world.apps.register({
  id: slots.stickers, name: '表情库', icon: 'smile',
  actions: [{op:'find', label:'查找', input:'关键词'}],
  render: () => ({title:'表情库', text:selected}),
  run: (_op, {q}) => { selected = q ?? '未选择' }
})
const unlink = world.apps.link('example_preview', slots.stickers)
// 停用时依次调用 unlink() 和 remove()
```

上例仅展示接入形态。预留标识为 edge、co-watch、qq、stickers、duo-game，对应 M4-B、M5 和 M6。没有注册时不会在桌面出现。消息、相册、游戏、指南针、笑脸、星光和手机图标的取值见 `src/apps.ts`。

## 主人面板与原生文件

- 主人通过 WebUI 或 Windows 小窗走同一套面板方法。state、notes、history、preview、organize、export、pin、preview-app、read、act、app-page 和 app-action 均为界面调用。公开图片通过 picture 预览，外来文字和记忆正文做转义处理。
- consoleUrl 默认 auto，只接受 IPv4 本机回环。读闹钟后逐项核对部署目录的 alarms.json。通过 `memory:cormini/panels/workspace` 使用 tree、read、write 和 remove。目录只允许筛选过的 md、txt。文件名包含凭据关键词、隐藏路径、上级目录、盘符和反斜线会被拒绝。摘要每批最多读取六篇，全文检索按批次继续，不在便签库缓存正文。
- memory-prepare 校验路径、非空原版本和草稿，返回原因、风险及 90 秒单次确认编号。新预览会作废旧编号。memory-cancel 主动取消。memory-confirm 只接受编号和显式确认，先消费编号，再向原生接口提交 `write [path,content,baseRevision]` 或 `remove [path,baseRevision]`。冲突不自动覆盖。操作结果不确定时先重读。
- 只有原生返回提交编号时才提示可找回。通过原生「版本历史」按路径查看改动前的版本，核对后恢复草稿，已删除文档可按原路径重建。若显示未提交，先检查原生 Git 状态。插件回退与记忆内容恢复分别处理。

## 实测方式

`pnpm test:smoke` 默认模拟原生接口。可把 POCKET_CORMINI 指向本机可信的 cormini 源码目录（含 persona），同一命令将直接加载 GitWorkspaceMemory 与 workspaceInvoke，校验初始、编辑、删除共三个版本，并逐字读回。临时样本始终放在仓库忽略的独立目录。Windows 构建完成后使用 `pnpm sandbox --desktop` 复验桌面小窗。沙盒模拟 desktop-pet 为 inactive，输入 q 退出后清理本次隔离数据。
