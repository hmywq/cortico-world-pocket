# 口袋手机应用接入指南

已有工具只需演出，选第一档。需要独立桌面图标、详情和按钮，选第二档。两档都复用静态 `pocket_use`，无需修改 `ENV_PROMPT.md`、工具声明或手机前端。

在可信的同进程适配器里取得**已启动**的 `PocketWorld` 实例 `world`。以下代码以仓库根目录为例。独立插件进程无法直接传入回调，需要由持有该实例的宿主适配器完成注册。手机停用会清理注册，重新启用后再挂载。

## 第一档 · 让现有动作在手机上演出

```ts
const unlink = world.apps.link('my_collect', 'stickers')
const present = () => world.apps.present('stickers', 'collect')
// 已有工具走 link，本地事件可直接调用 present()。同一动作选一种。
// 插件停用时调用 unlink()
```

- `link(tool, id)` 监听工具开始。目标须已安装，工具名不能重复，不能绑定 `pocket_use`。它只安排页面展示，不调用工具处理器。
- `present(id, action)` 用微任务通知界面。返回值只说明目标是否存在。`link` 和 `present` 会让开正在使用的页面、其他应用和关窗后的两分钟冷却期。跳过的请求不补弹。动作名使用固定短词，不传消息、账号、文件路径或密钥。
- QQ 有专用临时演出，会让位给显式的同名映射。请避免重复绑定内置动作。

## 第二档 · 注册一个标准应用

```ts
import {slots, type PhoneApp, type PocketWorld} from './src/index.ts'

export function mountGallery(world: PocketWorld) {
  let caption = '暂无作品'
  const app: PhoneApp = {
    id: slots.gallery, name: '相册', icon: 'image',
    actions: [{op: 'find', label: '查找作品', input: '关键词'}],
    render(signal) {
      signal.throwIfAborted()
      return {title: '最近作品', text: caption}
    },
    run(op, {q}, signal) {
      signal.throwIfAborted()
      if (op === 'find') caption = '正在查找「' + q + '」'
    }
  }
  const remove = world.apps.register(app)
  return {
    created(title: string) {
      caption = title.slice(0, 80)
      world.apps.present(slots.gallery, 'created')
    },
    dispose: remove
  }
}
```

接入时运行 `const gallery = mountGallery(world)`。生图插件完成后调 `gallery.created('月下小屋')`，停用时调 `gallery.dispose()`。这是 M6 相册的文字预览示例，实际图片读取、鉴权与搜索由生图插件提供。可在同一手机上依次试以下两个请求。

```json
{"op":"open","app":"gallery"}
```

```json
{"op":"find","app":"gallery","args":{"q":"月光"}}
```

### 独立扩展游戏示例

内置游乐厅使用独立的 `arcade`。`duo-game` 仍供其他插件演示回合。下面的示例不访问内置游戏连接，第三方插件自行管理配对与回合。

```ts
let turn = '等待另一只桌宠'
const uninstall = world.apps.register({
  id: 'duo-game', name: '双宠游戏', icon: 'gamepad-2',
  actions: [{op: 'ready', label: '准备'}],
  render: () => ({title: '双宠游戏', text: turn}),
  run(_op, _args, signal) {
    signal.throwIfAborted()
    turn = '本机已准备'
  }
})
// 联机插件收到合法回合后更新 turn 并调用 world.apps.present('duo-game', 'turn')
// 停用时调用 uninstall()
```

## 发布前自查

1. id 和 op 用小写字母开头，可带数字、下划线、连字符，最多 24 位。避开内置 id、home、video、open、close、state 和对象原型名。图标可选 `image`、`gamepad-2`、`message-circle`、`compass`、`smile`、`sparkles`、`smartphone`。
2. 应用名、标题、按钮和输入提示均为 1～16 字符。最多六个动作。声明 input 时只接受 1～180 字符的 q，否则只接受空参数。显式传 app，避免动作重名。
3. render 只读，返回最多 500 字符的纯文本。模型也能读到，勿放私人数据。短回执按估算 200 Token 限制，重要信息放在最前。run 自行鉴权，处理取消。两者都可异步。
4. 测试安装、调用、取消、卸载和再次启动。禁止向宿主添加额外模型工具。执行 `pnpm check:all`，再执行 `pnpm build:player`。

## v0.8 手机应用商店注册协议

已有的 `world.apps.register(app)` 保持即装即用。新扩展建议改用 `const dispose = world.apps.offer(app)`，参数沿用上面完整的 PhoneApp 例子。首次上架只显示在商店，用户安装后桌面和唯一的 `pocket_use` 才会显示该项。按 id 记录选择，扩展重启重新上架时沿用。扩展退出调用 `dispose()` 注销提供方，扩展持有的数据自行保留。禁用时停止旁路映射和模型分发。宿主内的可信代码才能注册回调，网页应用只能提交名称、公开入口和图标。

- 安装变化通过 `apps` 消息刷新。旁路演出仍用 `link`、`present`，安装前不绑定。扩展图标可在手机设置中更换。UI 在 `.screen` 接收 `pocket:badge`，detail 为 `{app:'qq',count:3}`，0 清除。QQ 专用扩展可接管内置 qq 槽位，撤销后退回原生临时演出。
- 小电视 `CinemaState` 在约片放映时带 `cinemaSession` 与 `coWatchSync`。后者含从 0 开始的序号、播放秒数、暂停状态与单调递增版本。退出合屏即移除这两个字段。外部联动继续使用 `onActivity` 获取轻量活动，禁止转发整份播放对象或媒体地址。

`world.onActivity(({app,action,sequence})=>{})` 只提供应用 id、动作和序号。返回值为取消订阅的函数。接收端可按序号去重。保留 `slots.studio` 和 `slots.experience`。已有书房扩展可通过 `slots.study` 接管内置书房入口，注销后还原；便签和原生记忆仍有独立入口。

## v1.0.0 本机陪伴

- 手机自己的 `companion`、`mood` 和 `arcade` 面板操作只供界面使用。订阅者只收到状态变化通知，配对码、棋局和记忆正文不进通知。不要通过 `onActivity` 拼装这些面板的私有操作。
- 与 QAQ 的《情绪与记忆 1.7》联动以宿主激活状态为准。读取本机公开面板后只投影六轴。向同进程已注册的 `cortico.worlds.emotionMemory.v1` 调用 `applyLifeEvent`，发送预定义分类及固定短语，变化量为空。缺少任何接口都不会加载外部源码、启动额外服务或向模型发消息。
- 没有情绪扩展时使用手机自身的专注状态、游戏状态与足迹。游戏待配对或进行中、专注计时期间暂停闲时灵感。结束后沿用既有冷却和勿扰设置。

## v1.1.0 · 把自己的小游戏放进游乐厅

已加载的可信本机扩展取得 PocketWorld 后，调用一次 `world.games.register` 即可。注册立即生成大厅卡片。单局逻辑只提交文本格子，手机负责按键、屏内动作、有效回合与结算足迹。以下是两格的最小可玩例子。

```ts
const dispose = world.games.register({
  id: 'pickstar', name: '摘星', columns: 2, help: '点亮星星',
  start() {
    let result: '胜' | '负' | undefined
    return {
      view: () => ({ cells: ['★', '☁'], status: '选一格', result }),
      move(i: number) { result = i === 0 ? '胜' : '负' }
    }
  }
})
// 扩展卸载时调用 dispose()
```

- 编号以小写字母开头，2 至 23 个字符。2 至 6 列，至多 36 格，按行从 0 编号。每格最多 6 个字符，可传 disabled 数组禁用格子。未揭晓的答案留在闭包，仅把可见内容交给 view。result 只取「胜」「负」「平」，结束后再开新局。
- 桌宠先 open arcade，用 arcade 的 do=games 查看目录，do=solo 加 game=pickstar 开局，do=move 加 cell=0、version=1 落子，do=state 查询，again 重开，leave 离开。可按本版本 tests/alive.test.ts 复测。
- 注册接口不加载下载脚本。回调与宿主同进程，只有受信任代码适合注册。不得执行外部文字、读取凭据或从游戏发信。手机不把配对码、文件路径或隐藏牌面交给模型。五子棋和四子棋保留原来的棋手、联机与重赛协议。
