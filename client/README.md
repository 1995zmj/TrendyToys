# TrendyToys Client

Cocos Creator 3.8.8 + TypeScript 的竖屏小游戏：**潮玩抓抓乐**（微信小游戏已接入，抖音小游戏可出包）。

当前为**单机可玩闭环 + 登录门禁**：启动先登录（微信一键登录 / 游客试玩），
再进入抓娃娃、集图鉴、重复款回收金币、金币耗尽领补给的循环。
金币和图鉴按账号存在本地；云端积分同步放在下一阶段。

## 玩法

- 点住左下/右下按钮移动爪子（键盘 ← → 也可）
- 点「抓取」放爪；爪子会下落到当前位置最近的潮玩
- 抓中后自动送回左侧出口：新款入图鉴 +10 金币，重复款回收 +5 金币
- 集齐 8 款触发图鉴奖励 +200 金币，可开启新一轮
- 每次抓取消耗 15 金币；金币不足时弹出补给站，领取 80 金币

初始金币 120，首屏 11 个位置保证 8 款潮玩各至少出现一次。

## 登录

- 启动先显示登录页，按平台显示对应入口：
  - **微信一键登录**（微信小游戏）：`wx.login` → `POST /v1/auth/wechat` → `game_token`。
  - **抖音一键登录**（抖音小游戏）：`tt.login` → `POST /v1/auth/douyin` → `game_token`。
  - **游客试玩**：生成本机 guest id，不请求服务端，直接进入游戏。
- 只在首次登录时命名：拿到平台昵称用昵称，拿不到按平台生成「微信玩家xxxx」/「抖音玩家xxxx」；
  之后登录不再改名。
- 本地存档按账号隔离：`trendytoys.save.v1.<accountId>`；游客 id 持久化在本机。
- 游戏内「图鉴 → 切换账号」会清除登录态并回到登录页，原账号进度仍保留。
- 微信登录需要 `WECHAT_APPID` / `WECHAT_SECRET`，抖音登录需要 `DOUYIN_APPID` / `DOUYIN_SECRET`，
  都只放后端环境变量并部署 `game-api`。微信步骤见
  [微信登录接入](./docs/微信登录接入.md)，抖音见 [抖音小游戏打包](./docs/抖音小游戏打包.md)。

## 操作与界面

- 顶部：金币、图鉴进度（点图鉴打开收集面板）
- 中部：机台、爪子、滑轨、玩具堆、出口
- 底部：左移 / 抓取 / 右移
- 图鉴面板：8 款收集状态、稀有度、重复数量、开启新图鉴
- 安全区：异形屏按 `sys.getSafeAreaRect()` 自动留边

## 项目结构

```text
assets/
  scenes/
    main.scene            # 入口场景（Canvas + Camera + GameApp）
  resources/
    audio/                # click/drop/clunk/coin/win/fail 短音效
  scripts/
    core/                 # 事件总线、存储、资源、UI 栈
    platform/Platform.ts  # Web / 微信差异
    game/
      GameApp.ts          # 启动、设计分辨率、登录门禁、调试钩子
      LoginScreen.ts      # 登录页：微信一键登录 / 游客试玩
      AuthService.ts      # 登录态、guest id、game_token 本地保存
      ClawGame.ts         # 机台渲染、爪子状态机、HUD、图鉴/补给/切换账号
      GameState.ts        # 金币/图鉴本地存档
      GameConfig.ts       # 数值与配色
      ToyTypes.ts         # 8 款潮玩的 Graphics 绘制与抽取权重
      Sfx.ts              # 音效预加载与播放
      ui/UiKit.ts         # Label/Graphics/糖果按钮/补间工具
```

所有美术均由 Graphics 运行时绘制，不依赖外部图片；首包只有引擎、脚本和几十 KB 音效。

## 本地构建

```bash
# 浏览器预览（调试）
"C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "G:\TrendyToys\client" \
  --build "platform=web-mobile;debug=true"

# 微信小游戏（开发调试）
"C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "G:\TrendyToys\client" \
  --build "platform=wechatgame;debug=true"

# 微信小游戏（发布包，当前约 3.1 MB）
"C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "G:\TrendyToys\client" \
  --build "platform=wechatgame;debug=false"

# 抖音小游戏（发布包，当前约 3.4 MB）
# AppID 已填在 build-config/bytedance-mini-game.json，换账号时再改
"C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "G:\TrendyToys\client" \
  --build "configPath=G:\TrendyToys\client\build-config\bytedance-mini-game.json"
```

产物：

- `build/web-mobile`
- `build/wechatgame`（`game.json` 已固定 `deviceOrientation: portrait`）
- `build/bytedance-mini-game`（抖音小游戏）

微信开发者工具 → 导入项目 → 选择 `client/build/wechatgame`。
AppID 已在 Cocos 构建面板配置为项目自己的小游戏 AppID；换机器时重新填自己的 AppID。
申请流程见 [申请微信小游戏 AppID](./docs/微信小游戏AppID申请.md)。

抖音开发者工具 → 导入项目 → 选择 `client/build/bytedance-mini-game`，项目类型选「小游戏」。
抖音登录尚未接入，当前可用游客试玩；打包、域名和待办见
[抖音小游戏打包](./docs/抖音小游戏打包.md)。

微信登录还需要：

- 后端 `game-api` 已配置 `WECHAT_APPID` / `WECHAT_SECRET` 并部署；
- 正式版仍需在微信公众平台 → 开发管理 → 开发设置 → 服务器域名，把
  `GameConfig.apiBaseUrl` 的域名加入 request 合法域名（开发者工具可临时关闭域名校验）。

详见 [微信登录接入](./docs/微信登录接入.md)。

## 客户端 GM 面板（开发用）

游戏右上角常驻一个「GM」按钮（由 `GameConfig.gmEnabled` 控制），面板内：

- **+1000 积分**：微信账号会调用 `/v1/gm/self/points` 增加云端积分，同时加本机金币；
  游客账号只加本机金币。
- **删除自己的账号**：微信账号调用 `/v1/gm/self/delete`，删除云端玩家、身份、余额、
  流水，并清除本机存档；游客账号只清本机存档。删除后回到登录页。
- 删除和加积分都只作用于当前登录账号，不接受 player_id 参数。

服务端由 `GM_SELF_DELETE_ENABLED` 控制（et-dev 已开启）。**正式发布前必须**：

- 云函数设置 `GM_SELF_DELETE_ENABLED=false`；
- 客户端 `GameConfig.gmEnabled=false`；
- 重新构建发布包。

## 调试

本地/真机都会挂一个只读调试对象（不影响玩法）：

```js
__trendytoys.info()        // 账号、金币、图鉴、爪子位置、弹窗状态
__trendytoys.setCoins(0)   // 直接改金币（测试补给弹窗）
__trendytoys.grab()        // 触发一次抓取
__trendytoys.logout()      // 清除登录态（下次进入会回登录页）
```

## 数值（GameConfig.ts）

| 项 | 值 |
|---|---|
| 初始金币 | 120 |
| 单次抓取 | 15 |
| 新款奖励 | 10 |
| 重复款回收 | 5 |
| 集齐奖励 | 200 |
| 补给 | 80 |

## 已验收

- Web 端无头浏览器实测：登录页 → 游客登录 → 抓取、图鉴入册、金币结算、重复款、
  补给、图鉴重置、切换账号
- 微信小游戏构建通过：release 3.1 MB，音频资源已打进首包
- 抖音小游戏构建通过：release 3.4 MB；抖音开发者工具模拟器已验证启动、真实抖音登录、
  游客登录、抓取、图鉴入册和金币扣减（真实登录创建玩家「抖音玩家72AF」）
- 已用项目自己的小游戏 AppID 构建，并在微信开发者工具模拟器验证登录页、HUD 与游戏首屏
- 微信真实登录已联调通过：`wx.login → game-api → game_token`，CloudBase MySQL 自动创建玩家
- 竖屏 750 设计宽，FIXED_WIDTH 自适应高度 + 安全区（登录页同样处理安全区）

> AppID 填在 Cocos 构建面板（`profiles/` 已被 `.gitignore` 忽略）。换机器开发时，
> 在构建面板重新填自己的 AppID 即可，构建产物里的 `project.config.json` 会自动更新。

## 下一步

- 微信登录联调：配置 `WECHAT_SECRET`、部署 `game-api`、加 request 合法域名后做真机验证
- 接入服务端 session/积分结算，替换本地 `GameState`（登录 token 已经拿到）
- 开放数据域好友排行榜、分享卡片
- 更多潮玩款、抓取难度/重量、连抓奖励
- 正式美术替换 Graphics 占位图（保持资源路径不变）
