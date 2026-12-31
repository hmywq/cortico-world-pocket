# 口袋手机协议 6 · 第一波

World ID 为 `pocket`。唯一模型工具是 `pocket_use`，名称遵守 API 6 的前缀约定。声明固定为 `{op, app?, args?}`。切页、装卸应用和手机名称只改变回执或界面。根目录 ENV_PROMPT.md 为静态提示，默认环境变量表为空。宿主会整份替换部署提示。个性覆盖只需写一行 `{{pocketGuide}}` 和少量角色偏好。这个占位符只展开本版本固定的通用说明，永远不拼入时间、活动或用户数据。缓存命中率由上游计量。

## 使用顺序

回执的 `example` 是可交给同一工具的参数对象，`next` 仍用于翻页。外层 `op` 选动作，子动作统一写在 `args.do`。例如听歌用 `{"op":"song","args":{"do":"search","q":"晴天"}}`，而打开听歌页用 `{"op":"open","app":"music"}`。搜索结果的示例会带上实际编号。播放中用 `state` 看听歌页的 `status`、`seconds` 和 `muted`，只有进度大于零才会报 playing。参数冲突、错页或不支持的动作不会自动执行。

1. `{"op":"state"}` 返回当前页、简短状态和应用目录。收起时也能查菜单。有 `next` 时按原对象继续翻页。
2. `{"op":"open","app":"home"}` 回主屏，省略 app 也可。桌面隐藏图标仍保留应用。
3. `{"op":"open","app":"notes"}` 切到便签，回执含版本和动作。动作参数放在 args 下。内置动作允许省略 app，显式指定时必须匹配。扩展动作须指定 app。空页查看 hint。
4. `{"op":"close"}` 收起手机并释放播放视图。失败文本仍为 JSON，工具标记 failed。

面板 `state.focusGuard` 含 enabled、reason 和 quiet。reason 为 clear、game、busy、work、unknown 或 manual。面板调用 `focusGuard({enabled})` 持久保存开关，`window({command:"unfold"})` 手动接管。模型不能用这两个面板操作。桌宠自主开页只更新内容，原生窗口每次展示前检查专注状态，后台保持页面与播放。窗口只在本地保留最近六段动效的耗时、帧数、帧间隔和尺寸。

| 应用 | op | args 与效果 |
|---|---|---|
| clock | alarms | 可选 offset，只读原生闹钟、落盘核对标记和本机约片。设置用原生 alarm_set（note 和 at 或 in_minutes，可选 daily），改时先核实新闹钟，再用 alarm_cancel 传旧 id。读取失败先用 alarm_list 核实，不重复设置 |
| notes | notes | q 查找、archived 看归档、id 读单条、offset 翻页 |
| notes | save | text、rev、requestId，修改带 id，可附 category、tags、pinned |
| browser | go / snapshot / back / leave | go 带 url，支持 bili、douyin 或公开网址。抖音只可手动浏览，其他站点快照只列当前可见编号，返回后用新编号。leave 释放网页 |
| browser | bookmark | do 选 save 收藏当前页（可附 title）、list 查看编号（可带 offset）、open 按 id 打开、remove 取消当前页或指定 id。编号 0 为 B 站 |
| browser | type / swipe / tap | type 传搜索框 id、q 和可选 submit。swipe 传 direction，默认 down。tap 传 id，允许公开链接、视频和搜索框 |
| browser | page | url 初读，mode 选 auto、text 或 visual。pageRef 搭配 linkId 打开 L 编号，搭配 cursor 续读，搭配 page 翻 PDF 或视觉页 |
| browser | search / bili | q 搜索。search 可选 sources 数组，含 bili、tieba、moegirl、baike、nbnhhsh。bili 可带页码 page |
| browser | info / comments / subtitles | bvid、aid 或视频链接 url。字幕可指定 cid 或 p。评论 sort 选 hot、time，指定 rpid 或 root 看楼中楼。续读保留原参数，附 cursor，去掉 page |
| browser | wide / play / watch / cowatch | wide 用 on 布尔值切换横竖屏。play 带 bvid 和可选 page 在壳内打开官方播放器。watch 单看当前帧。模型只能用 on=false 关闭陪看，开启由用户点按 |
| store | apps | 只读已安装目录。应用多时按桌面回执里的 `next` 原样传入 `op` 和 `args` 继续翻页，每页上限 200 个估算 token |
| cinema | cinema | args.do 选 list（可带 offset）、search（带 q）、play（选片库 id 或 bvid，分 P 用 page）、shape（mode 选 portrait / landscape / theater）、note（带 text）、frame（当前帧）、reels（q 或 source=local/featured）、next/prev、history/books/dates、douyin、pause/resume/stop、quiet 和 invite（仅手机内提示） |
| about | set_wallpaper | wall 选 xingli、sushifish、mist、aurora、sunset、dust，替换内置壁纸 |
| memory | open | 提醒沿用原生记忆工具。模型拿不到面板正文和确认凭证 |
| stickers | pick | 可选 emotion、q，返回至多 6 个候选，别名与真实 QQ 标记分开。无编辑和删除权限 |
| album | capture | 不带参数。抓取可用视频帧，返回保存时间，不回传图片。可用 app=browser 或省略 app |
| music | song | do 选 search q（source 可选 auto、netease、bili、local）、play 或 favorite bvid、create name、add 或 remove list bvid、playlist 或 list 可带 list、mode mode=order/loop/one/shuffle、pause/resume/prev/next/stop。playlist 默认播放收藏，传 list 播放指定歌单，from 可选 favorites、playlist、local。bvid 为返回的原样曲目编号 |
| footprint | footprint | do=today 或 recent，最多 16 项，过滤私聊和网页标题。近七日从今天倒序 |
| arcade | arcade | do=games/state/solo/versus/move/again/resign/leave。solo 带 game，move 带 cell 和可选 version。配对码只限人操作 |
| study | study | do=state/start/free/pause/resume/finish。start 可带 minutes，默认 25 |
| qq | messages | do=unread/refresh/focus。仅计数与定位，正文和发送仍走 QQ 原生协议 |
| memory | journal | 核对目录在线与条数。无文件名、正文或写入票据 |
| album | photos | do=list offset?、caption id text requestId?、wallpaper id。只传照片编号、来源和时间 |
| about | appearance | do=state/theme/style/label/shape/interests/rhythm/quiet。只可加严勿扰，改昵称、主题、布局样式与屏幕形态 |
| notes | organizer | do=preview 或 history id offset?。归档与删除需主人确认 |
| stickers | sticker_info | 读取数量和情绪集合，不可改动表情包文件 |
| store | library | 浏览内置和已上架应用及安装状态，可传 offset。装卸由主人操作 |
| 已装网页 | launch | 显式带 app，仅打开已登记的隔离网页 |
| about | rename | name 为 1～32 个字符，示例「星海 Pro」 |

```json
{"op":"save","args":{"text":"复习积分","rev":0,"requestId":"note-001","tags":["学习"]}}
{"op":"bili","args":{"q":"冬季星空"}}
{"op":"rename","app":"about","args":{"name":"星海 Pro"}}
```

便签版本冲突后刷新。同次重试沿用相同请求编号和内容。SQLite 事务保存历史、版本与回执，归档排除置顶，最近一次归档可撤销。设备名称只写同库独立表，不占用便签版本。普通回执按加权估算限 200，生活应用动作上限 440、音乐 500、小电视 650，阅读和单次陪看限 800。网页编号快照限 600。模型拿到短编号和续读游标，完整链接留在面板。公开图像通过工具附件返回。文字续读不重复附图。

## 主题、相册与本地足迹

- `worlds.pocket.preset` 支持 `xingli`（默认）或 `sushifish`。面板 `state.preset` 决定快捷型号与重置默认值，`theme.style` 单独控制配色。旧调用没有风格字段时按星璃显示。
- 面板 `theme` 无参数读取。传 `mode`（light/dark）、`style`（xingli/sushifish）、`wall`（上表六种）或 `image` 数据地址写入。壁纸和图片互斥。单独传 `{reset:true}` 恢复当前预设的壁纸、风格与浅色模式。
- `album` 按 offset 每页 12 张。通过 `photo` 传 id 获取图片，`photo-import` 接收 image。PNG、JPEG、静态 WebP 单张不超过 4 MiB、最长边不超过 8192 像素、总计不超过 2400 万像素。不会传入本机文件路径。
- `worlds.pocket.galleryDir` 相对 World 数据目录，最多四段路径，留空关闭。读取本层与下一层安全子目录中的 PNG、JPEG 或 WebP（每张最多 4 MiB）。例如 `imggen` 会收录 `imggen/2026-11-11` 内的图片。外部图库只读，排除隐藏目录、链接和越界路径，目录缺失时仍可使用本机相册。
- `photo-note` 传 id、caption 和 UUID requestId，写入便签并关联原图。原图被删或外部文件变化后，配文保留，旧关联无法预览。删除只接受本机相册图片，`photo-prepare` 返回 90 秒单次 token，`photo-cancel` 取消，`photo-delete` 传 token 和 confirm=true。删除前复核文件状态。
- 手机网页底栏可以手动抓拍公开页面或视频。开启录屏隐私保护时停用普通网页抓拍。模型只抓当前视频，抓拍不调用识图。使用时请留意页面上本来就可见的信息。
- `footprint` 的 offset 为 0 到 29，0 是今天，按本地自然日倒序展示至多 500 条。列表本地保存 30 个自然日，跨日写入或启动时清理。便签、记忆、闹钟、消息仅记活动类别。网页和影音过滤敏感标题。录屏隐私保护开启后，不显示已有浏览和听歌标题、不记新标题、不显示或新增 QQ 及星邮私聊足迹。
- 面板的 `state.activity` 与已有 `activity` 流共用一个摘要。复用本机 `/api/worlds` 里已启用的公开工具清单，按 `onRunPhase.running` 归属到应用。只显示筛选过的应用名和本地词表中的动作。刚结束的动作保留 20 秒，未知工具仍参与避让。录屏保护不显示跨应用摘要。没有公开归属且无法分类时保留手机原状态。
- 星邮沿用足迹分类，如群聊、漂流瓶、动态、广场和狼人杀。操作类型取自已完成的结构化调用，不能据此判断成功、胜负或读取插件内部进度。只提取路由类别，不显示收件人、对话、身份或工具返回内容。其他应用的活动不会挂起手机动作、打开窗口或发送模型回执。

## 播放与隐私

Windows 听歌使用独立公开播放视图，在其他应用内通过迷你条控制。面板 `music` 的 op 支持上述动作及 prev、favorite，后者传 bvid 切换收藏，最多 100 首。收起手机释放播放器。字幕和封面不可用时保留歌名、播放控制和音浪。没有 Windows 组件时仍可搜索、整理收藏。

开启「一起看」后，按分 P 读取公开弹幕，匹配当前帧前 5 秒至后 1 秒，去重后至多 3 条。仅附在原有外部事件中。每分钟最多发起一次拉取，缓存当前分 P 15 分钟，失败静默降级。

Windows 书签用手机内嵌播放器打开 BV 视频，保留分 P。通用播放器标题会替换为 BV 号。网页面板的公开阅读入口按链接读取正文，视频可转至简介或对应分 P。

书签存于 `notes.sqlite` 的独立表，最多 100 条。每条只保存自增编号、公开 HTTP(S) 地址和至多 40 字的标题。保存前检查域名解析，拒绝内网、登录页、凭据和未知查询字段。仅保留公开导航参数，视频优先转为 BV 链接并保留分 P。书签列表每次至多返回 6 个短标题与编号。打开时沿用页面或手机网页的访问检查与回执预算。

默认「她在看」，实际播放有新帧且至少 1 秒后，每 150 秒至多取一帧，不取弹幕字幕，不发片尾事件。连续刷片保留观看模式与限频，切换模式会重置冷却。「安静挂播」撤回未投递内容并停采。勿扰期间停用自动抓拍，手动入相册独立。主人选择「一起看」后先核对播放进度，再按 18～24.5 秒的目标间隔取新帧。跳转可提前，错误后退避。每张 JPEG 最多 120000 字节。只采视频区域，平淡画面允许安静，结束时最多发一次收尾提示。

画面、字幕与弹幕共用 8.5 秒采集期限。跨进程宿主使用带附件的即时事件，同进程只保留最新的待发画面，入队后最多保留 30 秒。暂停、换片、关闭或切换观看模式会清空待发缓冲，已由宿主接收的附件遵循宿主留存规则。

网页与手机壳使用不同的 WebView2 环境。只在手机网页中手动登录，匿名阅读和截图预览不继承登录态。抖音主域与子域在导航开始时停止计时器。加载完成、手动操作、孤立环境求值和截帧前均核对导航状态或站点，禁止向抖音页面执行脚本。遇到验证时保留原页与外壳切换按钮。遇到没有可读字幕的影片不猜内容。

B 站视频搜索只向指定的 HTTPS 搜索接口发送公开访客标识。标识在内存中复用一小时，停用即清空。没有匹配结果时返回空列表，需要验证时停止请求，提示改用手机网页搜索。

## 接入 Phone App SDK

详见[接入指南](EXTENSION_GUIDE.md)。内置应用占用 `stickers`、`music`、`album`、`footprint`。QQ 使用瞬时演出层，不注册常驻消息入口。旧版公开的 `slots.messages` 仍可由自定义应用注册，显式绑定的工具优先。

## QQ 与本地图库

- 看到发送、戳一戳或合并转发的函数项就安排唤窗。按项编号接收增量，确认会话后才将脱敏草稿放入输入框。执行前遇到中止、新一轮输入或超时会撤销。没有流式事件时沿用运行阶段演出，不为动画推迟 QQ 工具。
- 按会话取本机 QQ 消息，剥离头部、号码和消息编号，与最近半小时内已结束的本机发送动作合并，最多显示前 5 条。停用时清空内存。隐藏私聊时跳过历史读取和选图。抽屉只取表情索引中至多 11 张陪选图，目标图沿用原有读图校验。

- 收到有目标的 QQ 演出后，后台只读请求本机名单一次，最长等 1.2 秒。成功缓存 5 分钟，失败后 30 秒内不重复查询。号码仅用于内存匹配。群名、备注过滤数字和敏感词，最多 12 字。停用即清空。
- 快标沿用 `sticker-edit`，只提交 emotion。回传 changed 和新 rev 供连续修改，保存失败保留选择。

- `qq_send`、`qq_poke`、`qq_forward_by_id` 触发消息演出。`qq_image` 选图、`qq_qzone` 发布或回复、`qq_reminder` 添加或取消会等动作参数再展示。查历史、收件箱、列表和统计不唤窗。提醒用 clock 演出，不写原生闹钟。回调只入队，界面在后续事件循环显示，工具结束不确认消息送达。连续动作共用小窗，最后完成时重新计时 28 秒。
- 群聊和私聊的草稿、当前消息和历史气泡最多展示正文前 240 个字符，超出时追加「…」。保留日常数字和中文标点。先检查完整正文，含敏感词、链接、邮箱或七位及以上号码时整条隐藏。`worlds.pocket.hidePrivate` 默认关闭，开启后私聊隐藏备注、正文和图片。预览只在本机短暂显示，不进入模型回执、动作文件或便签。普通图片仅允许当前演出引用的 `image-` 文件，并校验独立的 image-index.json 和本地文件。
- 仅在受信的手机页面或宿主面板中调用 `stickers`、`sticker-picture`。图片请求只传登记的 file，以 `sticker-` 加散列前 16 位和扩展名定位。支持 PNG、JPEG、GIF、WebP，单张上限 4 MiB，拒绝链接和伪造格式。缺图跳过，额外的原始索引字段不发给页面。
- 主人批改用 `sticker-edit`，提交 rev、files 和 patch，字段可选 emotion、tag、label（也接受 alias）。删除先用 `sticker-prepare` 绑定版本和图片状态，再用 `sticker-delete` 提交 90 秒内有效的一次性 token 及 confirm=true。取消用 `sticker-cancel`。
- 同目录临时文件刷新后原子替换。删除先暂移图片，提交失败尝试复原。请避开其他程序批量写入。QQ 插件有独立内存缓存，手机只在本机数据库中记住手改字段，旧值被写回时优先使用这些标注。QQ 若写入第三种新值，以新值为准。删除文件缺失后不会再推荐。切换插件版本前备份图片、索引和手机数据库。

## QQ、发图和主动节律

- 手动进入的 QQ 页面走 `qq-phone`。原生名单按当前账号的 groups 和 privates 过滤，结合 convs 里的名称、活跃状态。手机按事件游标接收新消息，另只读同一数据目录中第 1 版 QQ 未读箱。按会话和消息编号去重。主动与混合模式均不替原插件确认已读。名单和正文只驻留内存，手机仅保存会话已读时间和设置。
- `qq-update` 仅推送数量、版本与隐私状态，前端通过 `pocket:badge` 更新桌面。号码和正文只在主动打开的会话中展开。录屏保护覆盖手机开关，保护时服务端不返回会话正文和真实身份。既有后台演出继续单独脱敏。
- 用户确认的发送请求会再次核对当前账号、目标和本机图片。QQ 插件的控制台只提供名单和事件流，不能直接下发消息。手机以 `pocket.qq-request` 交给桌宠模型，收件人和正文会进入宿主事件记录。会话中的「已交给桌宠」指请求已提交，「已请求 QQ 发送」指观察到了相应工具参数。只有原插件与 QQ 客户端能核对送达。没有插件时练习消息只留在当前进程。
- `sticker-import` 接受 begin、chunk、commit、cancel。临时批次 180 秒后过期。仅在显式确认、整批路径与解码校验、总量校验均通过后新增文件，按内容散列去重，不提取任何原始路径。手机保存自己新增的索引信息，抵御旧插件缓存回写。
- `sticker-policy` 影响手机的自动选图与发图。手机内发送和 `sticker-duel` 共用冷却，观察到外部 QQ 发图也会刷新冷却。其他插件自行调用的 QQ 发送由各自的限速策略管理。
- `rhythm` 沿用旧设置和时段，新装默认关闭。启用时每分钟检查一次空闲门槛，最多挂一条 `pocket.nudge`，只用 `piggyback`，宿主不支持则跳过。下一批投递时复核空闲、隐私、应用是否可用、设置版本与冷却，只从本地固定句子选一条。未读只判断有无，歌名、消息和自由输入的关键词不进入提示。桌宠可忽略，不会自动开窗、下棋、搜歌或播放。
- 轻分享默认关闭，启用后按 45 分钟全局冷却与 2 分钟有效期投递 `pocket.share`。它与闲时灵感分开设置。
- 手机收起时，QQ 演出、原生闹钟和记忆写入联动、扩展映射与直接展示请求共用两分钟冷却。已有应用、其他活动和结束后两分钟、置顶、专注、勿扰和播放中都会避让。闹钟列表与记忆查询不唤窗。被拦的请求不排队。手动操作和桌宠主动调用 `pocket_use` 照常处理。

## 主人面板与原生文件

- 主人通过 WebUI 或 Windows 小窗走同一套面板方法。state、notes、history、preview、organize、export、pin、preview-app、read、act、app-page 和 app-action 均为界面调用。公开图片通过 picture 预览，外来文字和记忆正文做转义处理。
- consoleUrl 默认 auto，只接受 IPv4 本机回环。闹钟优先 GET `world:desktop-pet/panels/alarms/list`，仅 404 时回退旧版 `world:coopanion`。原生工具结束后重新读取，逐项核对部署目录的 alarms.json，不直接写入。面板返回 nativeUnavailable 时只展示本机约片并提示重试，不能据此判断闹钟是否设好。
- 通过 `memory:cormini/panels/workspace` 使用 tree、read、write 和 remove。目录只允许筛选过的 md、txt。文件名包含凭据关键词、隐藏路径、上级目录、盘符和反斜线会被拒绝。摘要每批最多读取六篇，全文检索按批次继续，不在便签库缓存正文。
- memory-prepare 校验路径、非空原版本和草稿，返回原因、风险及 90 秒单次确认编号。新预览会作废旧编号。memory-cancel 主动取消。memory-confirm 只接受编号和显式确认，先消费编号，再向原生接口提交 `write [path,content,baseRevision]` 或 `remove [path,baseRevision]`。冲突不自动覆盖。操作结果不确定时先重读。
- 只有原生返回提交编号时才提示可找回。通过原生「版本历史」按路径查看改动前的版本，核对后恢复草稿，已删除文档可按原路径重建。若显示未提交，先检查原生 Git 状态。插件回退与记忆内容恢复分别处理。

## 实测方式

`pnpm test:smoke` 默认模拟原生接口。可把 POCKET_CORMINI 指向本机可信的 cormini 源码目录（含 persona），同一命令将直接加载 GitWorkspaceMemory 与 workspaceInvoke，校验初始、编辑、删除共三个版本，并逐字读回。临时样本始终放在仓库忽略的独立目录。Windows 构建完成后使用 `pnpm sandbox --desktop` 复验桌面小窗。沙盒模拟 desktop-pet 为 inactive，输入 q 退出后清理本次隔离数据。

## 第三波 · 小电视面板

以下操作走已有的 cinema 面板。没有新增模型工具或提示词变量。

- reels 选择本地目录编号或 B 站查询。外链只使用站方公开播放器。连续切换绑定当前播放 key，拒绝上一条的延迟消息。通过 pocket_use 指定本地刷片遇到空库时，按关键词、兴趣或精选接着播放，回执标明实际频道。面板手动选目录仍可查看空库。
- dates 保存 1 至 20 个 BV 和分 P、伙伴名、时间与可选提前提醒。本机 SQLite 保存至多 20 条待播计划。只复用核对过的原生提醒时间，到点只在手机内提醒，不自动开窗或播放。点约片卡的「开播」才开始。重启仅补发 5 分钟内的到点提醒。后台没有定时 QQ 发送。
- room 开启一次性回环配对。主位只在 127.0.0.1 随机端口监听，双向校验随机质询与 HMAC，最多六次连接，两分钟过期，配对后立即关闭监听。舞台模式只读本机 /api/worlds 与 stage/status，按返回的已连接角色和舞台端口，在同一用户的临时目录短暂交接一次性配对信息，成功、取消或超时后清理。不使用原舞台配对码。
- 配对后主位只发会话、BV、分 P、播放序号、秒数、暂停状态与版本。副位可请求播放、暂停、切换和定位。握手中只交换显示名与认证所需的随机值和证明。两端分别加载播放器，本地视频、直链、网页、标题、账号和代理信息均不进入同步包。显示名限 16 字。进度偏差大于 1.25 秒时校准。连接关闭或 5.5 秒无数据会退出合屏。
- 开播或约片时邀主人需在 QQ 手动选中好友，确认有效期 30 秒，提交后冷却 180 秒。沿用 pocket.qq-request，收件方必须仍在监听名单，隐私、录屏或目标变化时拒绝。无连接时只显示本机提示。

## 第四波 · 书房、陪伴与游乐厅

### 本机状态

- `study` 复用 `notes` 与 `memory`。记忆修改通过 `memory-prepare` 提交原始路径、版本和草稿。用户确认影响后，以 90 秒有效的一次性票据调用 `memory-confirm`。取消、过期或原生版本冲突时不覆盖，不记成功足迹。
- `companion` 的 `state` 读取本地计时、足迹统计和开关。操作有 `start`（mode 为 pomodoro，minutes 为 1 到 180 的整数）、`free`、`pause`、`resume`、`finish`、`cancel`。设置用 `settings` 加 key 和 on，key 为 widget、bubble 或 share。设置和计时分别保存在原 SQLite 的 pocket_settings 中，不增加便签版本。重启后按本机时间续算，到期补记一次，暂停不累计。专注完成与完赛条目仅使用格式受限的本地时长或棋种、模式和胜负。
- 读取 `mood` 时先查本机 `/api/worlds` 的 emotion-memory 是否 active，再读 `/api/webui/providers/world:emotion-memory/panels/console/state`。只接受 enabled 为真且 axes_meta 含完整六项的结果。顺序为 valence、calmness、hurt、anger、energy、social_drive，值为 0 到 100。面板读取限时 1.5 秒，缓存六轴至多 30 秒。手机不保存对方的账户、设置、记忆、日志或提示。
- 类别仅发送给同进程的 `Symbol.for('cortico.worlds.emotionMemory.v1')`。调用为 `applyLifeEvent(type, label, [], label)`，label 为固定中文分类短语，绝不加入便签、昵称、标题、链接、文件名、时长或战绩。每类一分钟至多一次。同步关、录屏保护开、接口缺失时跳过。
- 映射为专注 digital_focus_companion、游戏 digital_game_companion、音乐 digital_listening、阅读 digital_open_read、观影 digital_video 和合屏 digital_watch_party。对方按自己的保留策略处理。没有通用写入代理。

### 加密联机

- `arcade` 使用 `solo`、`host`、`stage` 加 game（gomoku 或 four），`join` 加一次性 code，`state` 只读，`leave` 退出。配对沿用第三波的 IPv4 回环、120 秒限时、最多六次连接及 HMAC-SHA256 双向质询。游戏使用独立舞台交接文件、固定席位名和 128 位随机口令。影院继续使用原有格式。
- 游戏双方按握手随机量、会话和方向用 HKDF-SHA256 派生两把 AES-256-GCM 密钥。每方向用独立递增计数器和 16 字节认证标签保护有序报文。心跳为空行。自动配对只在舞台已连接且未收起时可用。加密包仅传开局棋种和合法动作，不传任意文本、账户、网址或路径。
- `act` 必须携带 session、当前 version 和 action。动作是 move 加 cell、resign 或 again。五子棋按行从 0 编至 120，四子棋传 0 到 6 的列号，由双方计算落点。副位请求由主位核对，双方本地复算。重复、越界、非本回合或旧版本的落子不能改变棋盘。版本从 1 开始，每个有效动作递增，跨重赛不重置。主位首局先行，双方同意后换先手。胜、负、平含认输只结算一次，断开不补判，5.5 秒无数据即回退。
