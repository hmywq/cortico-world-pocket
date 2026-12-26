# 手机交互协议 1

World ID 为 `pocket`。模型工具只有两个。主对话环境提示来自仓库根目录 ENV_PROMPT.md，若宿主有该 World 的部署覆盖则优先使用覆盖。输出使用可解析 JSON 文本，失败同时标记 ToolOutcome.failed。

## 读和写

| 工具 | 操作 | 关键参数 |
|---|---|---|
| pocket_read | state | 获取 rev、phase 和 app |
| pocket_read | notes | q 查找，archived 查看归档，id 读取单条 |
| pocket_read | alarms | 返回原生列表和 verified 核对标记 |
| pocket_read | page / search | url 读取网页，q 查百科和贴吧 |
| pocket_read | bili | q 搜索，page 指定结果页 |
| pocket_read | info / comments / subtitles | bvid 或视频 url，分 P 字幕可指定 cid |
| pocket_act | open / close | 掏出手机、收起并关闭独立播放窗 |
| pocket_act | play | bvid 为 BV 号，page 指定分 P，缺省 1。只在主人明确要求时开启 |
| pocket_act | save | text、rev、requestId；带 id 为修改；可附 category、tags、pinned |

```json
{"kind":"state"}
{"op":"save","rev":0,"requestId":"note-001","text":"主人复习高数","tags":["学习"]}
{"kind":"notes","q":"高数"}
{"kind":"info","bvid":"BV1CAxaeHEeH"}
{"kind":"subtitles","bvid":"BV1CAxaeHEeH","cid":26087195706}
{"op":"play","bvid":"BV1B7411m7LV","page":1}
{"op":"close"}
```

上面每行都是一次独立调用的参数。保存时先读版本。同一个 requestId 和相同参数重试只返回第一次结果，换内容要换编号。并发修改导致版本冲突时先刷新。SQLite 使用事务提交便签、历史和回执。全文用 FTS5 trigram，少于三字符用参数化子串查询。归档排除置顶，维护可撤销的最近一次归档批次，批次后单独修改的条目不会被撤销覆盖。

普通回执上限 200，阅读回执上限 800，均沿用上游加权估算，不是特定供应商的实际计费 Token。预算针对最终 JSON 字符串，包含键名、括号和转义。截断时显示 more，列表 offset 按已读条数、文本 offset 按已读 UTF-16 长度续读。网页和字幕按需重新请求，来源变化可能使位置变化。界面每次至多展示 24000 字符正文，超出可继续阅读。禁止通过参数开启视觉分支或把原生记忆传给模型。

## 主人专用的 phone 面板

`state / notes / history / preview / organize / export / memory / read / act / pin / preview-app` 通过面板调用，不注册新模型工具。归档时先取 preview，提交时携带同一 rev、confirm=true、请求编号和 archive 操作。撤销用 undo。删除需在界面二次确认，删除后不再展示，历史记录仍在本地库。导出为当前存活便签的 Markdown 或 JSON。

只读原生控制台地址默认为空，显式配置本机已核实的 http 回环地址后重新启用。闹钟调用 GET `world:coopanion/panels/alarms/list`，再只读核对宿主部署目录中的 alarms.json。记忆调用 `memory:cormini/panels/workspace/tree` 与 `read`，根据宿主契约用 POST 承载查询参数，不提供写操作。只展示筛选后的 md 和 txt，禁止上级目录、隐藏文件及常见秘密文件名。合法文本仍可能有私人信息，按需点开，不复制进手机数据库。

## 事件

面板订阅 phone、receipt、display、video 和 alarms 事件。video 事件只提供开关状态。面板的 state 可读取本次播放器进程、播放位置、尺寸、音量和音频活动，video 方法接受 play、pause、mute、sound 和 zoom 控制。模型读 state 只获得播放窗开关。onRunPhase 监听 alarm_set、alarm_list、alarm_cancel、write_file、edit_file、append_file、原冲浪工具和 pet_move_to。只使用正在执行的工具名，不读取整段模型输出和工作区正文。遇到工具失败没有回执时不显示成功。便签助手只保存明确交给手机的内容。
