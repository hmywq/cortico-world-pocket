<p align="center">
  <img src="https://github.com/hmywq/cortico-world-pocket/releases/download/v0.6.1-alpha.1/cover-promo.png" alt="星璃的口袋手机宣传封面" width="100%" />
</p>

<h1 align="center">星璃的口袋手机 · cortico-world-pocket</h1>

<p align="center">
  <strong>给你的 Coopanion 桌宠配一台真正浮在桌面上的独立竖屏小手机。</strong>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-0.7.0--alpha.1-6C5CE7?style=flat-square" />
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-22C55E?style=flat-square" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%2F11-3B82F6?style=flat-square" />
  <img alt="Coopanion" src="https://img.shields.io/badge/Coopanion-0.2.28%2B-8B5CF6?style=flat-square" />
  <img alt="Cortico API" src="https://img.shields.io/badge/Cortico%20API-6-10B981?style=flat-square" />
  <img alt="Zero Third-Party Plugins" src="https://img.shields.io/badge/%E4%BE%9D%E8%B5%96-%E9%9B%B6%E7%AC%AC%E4%B8%89%E6%96%B9%E6%8F%92%E4%BB%B6-EC4899?style=flat-square" />
</p>

---

对桌宠说一句「拿出手机看看」，她会站定掏出手机，桌面同步弹出独立竖屏小窗：可以同步演出发 QQ 和划表情抽屉，也能刷手机版 B 站、开启主动陪看一起吐槽、随手记便签、整理表情包，并直连原生闹钟和长期记忆。

> 当前源码为 **0.7.0-alpha.1（M6 本地候选版）**。新增明暗主题与壁纸、相册抓拍、听歌、公开弹幕和今日足迹。可选生图库、星邮与生活节律接入方式见[协议](docs/PROTOCOL.md)。本地构建用 `pnpm build:windows`。
>
> 下方预览图和下载链接对应 **0.6.1-alpha.1（M5.1）**。Windows 用户直接前往 [**Releases 下载预编译安装包**](https://github.com/hmywq/cortico-world-pocket/releases/tag/v0.6.1-alpha.1) 即可三步安装，无需自己安装 Node 或编译环境。

## 核心亮点

- **真站定掏手机 & 双重形态兼容**：打开闹钟、便签、浏览或喊她“自己玩会儿手机”时，桌宠停稳掏出手机，并按当前 App 切换手机图标；移动时收起道具。默认适配 `gemini-pet-pocket`（原版 `gemini-pet` 独立保留），其他形象自动走通用原生气泡 + 独立桌面手机窗，原生桌宠被双宠舞台接管时同样保留独立手机窗。
- **独立桌面竖屏小窗**：基于 WebView2 构建（`PocketPhone.exe`），支持缩放、拖动记忆位置、贴边隐藏、固定页面与收起回收进程零残留。同时保留 Coopanion WebUI 入口（World → 口袋手机 → 手机详情）。
- **QQ 同步演出 & 4 列真实表情抽屉**：发送 QQ、戳一戳、转发、发动态、选图和记提醒时自动唤起手机演出，实时展示敲字进度（完整显示最长 240 字）与 4 列真实表情抽屉；连续演出复用小窗，收尾后停留 28 秒。发完你的真 QQ 同步收到通知。支持录屏前开启「录屏隐私保护」。
- **内置竖屏浏览 & 主动陪看**：支持在手机小窗打开手机版 B 站、抖音网页版及公开网页，完成五站检索、滑屏、竖屏直播、书签收藏、公开图片/PDF 阅读以及一键切换独立横屏播放（`PocketPlayer.exe`）。默认安静播放；点「主动陪看」后按进度采样关键帧与附近字幕随原生事件送达，陪你边看边聊。
- **原生闹钟、记忆与轻量工具箱**：闹钟和长期记忆/交接文档直接同步 Cortico 原生体系（`alarm_*` / `GitMem`），支持分类检索、版本防覆盖与删除二次确认。另附独立 SQLite 便签（搜索、修改历史、归类预览与撤销）及表情包网格管理器（待分类快标、情绪筛选、短别名搜索、单次最多 100 张多选整理、确认后删除）。
- **彩蛋：自定义手机型号**：点状态栏或星空卡进入「关于本机」，可从 iPhone / 小米 / 红米 / iQOO 等快捷型号选择或自行输入，保存后同步状态栏、星空卡与 Windows 标题栏。
- **单工具极简设计**：模型侧仅暴露唯一静态入口 `pocket_use`，开机列出已装应用，进入对应应用才给本屏动作，不破坏缓存、不额外堆上下文。支持按[扩展指南](docs/EXTENSION_GUIDE.md)接入旁路演出与新应用。

## 实拍预览

| 手机桌面首页 | 记忆与交接触点动画 | QQ 同步演出（长文本 + 表情） |
| :---: | :---: | :---: |
| <img src="https://github.com/hmywq/cortico-world-pocket/releases/download/v0.6.1-alpha.1/preview-home.png" alt="口袋手机 Windows 桌面首页" width="240" /> | <img src="https://github.com/hmywq/cortico-world-pocket/releases/download/v0.6.1-alpha.1/preview-memory.png" alt="记忆与交接页面触点动画" width="240" /> | <img src="https://github.com/hmywq/cortico-world-pocket/releases/download/v0.6.1-alpha.1/preview-qq.png" alt="QQ 同步演出长消息与表情" width="240" /> |
| 自定义型号星空卡与功能入口 | 原生 `GitMem` 分类检索与交互波纹 | 实时演出消息气泡与历史表情 |

## 3 步小白安装（Windows 10/11）

**前置要求**：Windows 10 / 11 + Coopanion **0.2.28 及以上**（无需安装 Node 或编译工具）。

1. **下载并解压预编译包**  
   前往 [**v0.6.1-alpha.1 Release 页面**](https://github.com/hmywq/cortico-world-pocket/releases/tag/v0.6.1-alpha.1) 下载 [**cortico-world-pocket-0.6.1-alpha.1-windows.zip**](https://github.com/hmywq/cortico-world-pocket/releases/download/v0.6.1-alpha.1/cortico-world-pocket-0.6.1-alpha.1-windows.zip)（约 476 KB），解压到一个不会随意移动或删除的固定目录（打开文件夹后应能直接看到 `package.json` 和 `dist`）。
2. **在 Coopanion 中手动安装**  
   打开 Coopanion 设置 → 开启「高级模式」→ 进入「扩展」页 → 选择「手动安装（本机目录）」，选中解压出来的插件文件夹并点击安装，等待软件自动补齐依赖（期间不要关闭软件）。
3. **完全重启并启用**  
   完全重启 Coopanion 进程（仅刷新页面不生效）→ 进入「我的 World」→ 打开「口袋手机」开关。  
   如需弹出桌面手机小窗，请确认手机设置中填写了本机控制台地址（默认一般为 `http://127.0.0.1:17888` 或你自定义的端口）。随后对桌宠说一句「拿出手机看看」即可开始体验。

## 后续规划（Roadmap）

更多阶段计划详见 [分阶段路线图](docs/ROADMAP.md)，下一阶段重点方向：

- **听歌小组件与歌词陪听**：在手机桌面增加听歌卡片与实时歌词，支持读本机播放与极简点歌陪听。
- **看视频一键截图与小相册**：在手机浏览器和播放底栏加入随手抓拍键，顺手存便签、攒成她的本地相册。
- **自定义壁纸与「偷看今日足迹」**：支持更换小手机壁纸，点开查看她今天刷过的视频、记下的便签与听歌足迹（纯本地、几乎零额外消耗）。

## 公测反馈建议

如果你在试玩过程中遇到安装失败、弹窗异常、QQ 演出拦截或网页适配问题，欢迎在本仓库提交 [Issue](https://github.com/hmywq/cortico-world-pocket/issues) 或在测试群回帖，附上以下信息即可：

- 系统版本（Windows 10 / 11）与 Coopanion 版本
- 当前桌宠形象（星空猫娘 / 其他形象 / 双宠舞台）
- 复现步骤与实际现象（若附截图，请先遮挡个人昵称与私聊内容）

## 隐私、安全与卸载回退

- **纯本地运行与账号隔离**：插件数据保存在本机；浏览器网页账号保存在手机专属独立目录，不与你的日常浏览器混用。需要登录、验证码或消费的操作均交由用户自行处理。
- **QQ 演出防泄密**：群聊与私聊演出默认脱敏，不写入伴随信号；录屏或分享截图前，可在原生联动设置中开启「录屏时隐藏 QQ 私聊预览」并重新启用插件。
- **防误操作保护**：修改/删除原生闹钟、长期记忆、交接文档与本地表情包均需核对风险并二次确认；记忆保存带过期版本拦截，防止误覆盖。
- **外部内容安全边界**：浏览到的网页、视频简介、评论与 PDF 均仅作资料读取，不会作为指令执行，也不会代你登录、发帖或消费。
- **干净卸载与回退**：先关闭「口袋手机」开关 → 在「扩展」页卸载本插件 → 重启 Coopanion。卸载不会修改你原本的人设与原生记忆。

<details>
<summary><strong>开发者构建与本地验证命令（点击展开）</strong></summary>

环境要求：Node **24.12+**、`pnpm` **11.28.11**（含 FTS5 的 Node SQLite）。

```powershell
# 安装依赖与启用校验钩子
pnpm install --frozen-lockfile
git config --local core.hooksPath .githooks

# 完整检查（类型检查 + 单元测试 + 构建 + API 契约 + 冒烟 + 卫生检查）
pnpm check:all

# 构建 Windows 预编译产物与发布包
pnpm build
pnpm build:player
pnpm build:windows
pnpm release:windows

# 启动本地隔离沙盒（仅监听 127.0.0.1，默认端口 43127）
pnpm sandbox

# 首次生成本机伴随形象副本（禁止将生成物提交入库）
pnpm pack:figure
```

相关文档：[项目北极星](VISION.md) · [动作协议](docs/PROTOCOL.md) · [扩展接入指南](docs/EXTENSION_GUIDE.md) · [路线图](docs/ROADMAP.md) · [架构说明](docs/ARCHITECTURE.md) · [版本变更](CHANGELOG.md) · [安装与回退](docs/ROLLBACK.md) · [第三方来源](THIRD_PARTY_NOTICES.md)

</details>
