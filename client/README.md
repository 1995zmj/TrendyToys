# TrendyToys Client

Cocos Creator 3.8.8 + TypeScript + [Oops Framework](https://github.com/dgflash/oops-plugin-framework) 的竖屏小游戏：**潮玩抓抓乐**（微信 / 抖音小游戏均已接入）。

当前为**单机可玩闭环 + 登录门禁**：启动先登录（微信 / 抖音一键登录 / 游客试玩），
再进入抓娃娃、集图鉴、重复款回收金币、金币耗尽领补给的循环。
金币和图鉴按账号存在本地；云端积分同步放在下一阶段。

## 玩法

- 点住左下/右下按钮移动爪子（键盘 ← → 也可）
- 点「抓取」放爪；爪子会下落到当前位置最近的潮玩
- 抓中后自动送回左侧出口：新款入图鉴 +10 金币，重复款回收 +5 金币
- 集齐当前卡池（默认 40 款）触发图鉴奖励 +200 金币，可开启新一轮
- 每次抓取消耗 15 金币；金币不足时弹出补给站，领取 80 金币

初始金币 120，首屏 11 个位置从当前卡池随机取不重复的 11 款，其余靠补货出现。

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
- 图鉴面板：当前卡池收集状态、稀有度、重复数量、分页（每页 10 张）、开启新图鉴；卡片可按住拖动看 2.5D
  倾斜/全息，点已收集卡打开大卡详情
- 安全区：异形屏按 `sys.getSafeAreaRect()` 自动留边

## 项目结构

```text
extensions/
  oops-plugin-framework/    # Oops Framework 插件（GitHub master）
  oops-plugin-excel-to-json/# Excel 配表插件（本地安装，gitignored）
assets/
  scenes/
    main.scene              # Root（game/gui 分层 + Main）
  resources/
    config.json             # Oops 游戏配置 + GUI 层级
    audio/                  # click/drop/clunk/coin/win/fail 短音效
    common/prefab/mask      # 弹窗遮罩（框架层使用，需预加载）
    gui/prefab/             # login / game / collection / refill / complete / gm / cardGallery / cardDetail
  bundle/game/
    config/game/Cards.json  # 卡牌表（由 Excel 生成，随 game 热更包）
    art/toys/winter/        # 40 张卡面（01-carrot.png ... 40-first-snow.png）
  script/
    Main.ts                 # extends Root，注册 UIConfig 并打开登录窗口
    config/TableCards.ts    # 卡牌表行类型（由 Excel 生成，勿手改）
    SafeStorage.ts          # oops.storage 封装 + 旧明文存档迁移
    platform/               # 平台适配层（游戏层只依赖接口）
      Platform.ts           # 门面：导出 IPlatform 单例与能力接口
      PlatformTypes.ts      # IAuthProvider / IHttpClient / IDeviceService
      PlatformFactory.ts    # 平台注册与探测（抖音 → 微信 → Web）
      MiniGamePlatform.ts   # 微信/抖音公共基类
      WechatPlatform.ts     # 微信登录（wx.login）
      DouyinPlatform.ts     # 抖音登录（tt.login / anonymousCode）
      WebPlatform.ts        # Web：fetch + 游客
      HttpClients.ts        # wx/tt.request 与 fetch 适配
    game/
      card/                 # 统一卡牌组件（PrefabCard、CardTilt、CardDetailView、CardGalleryView）
      ui/UIConfig.ts        # UIID + UIConfigData（窗口层级/预制路径）
      ui/UiKit.ts           # Label/Graphics/糖果按钮/补间工具
      ui/PanelKit.ts        # 弹窗面板/关闭按钮/金币图标等绘制
      ui/PrefabButton.ts    # 预制体按钮组件（绘制/按下缩放/回调）
      ui/PrefabPanel.ts     # 预制体弹窗面板组件（背景/标题栏）
      view/LoginView.ts     # 登录页：平台一键登录 / 游客试玩
      view/GameView.ts      # 机台渲染、爪子状态机、HUD、音效
      view/CollectionView.ts # 图鉴窗口
      view/RefillView.ts    # 补给窗口
      view/CompleteView.ts  # 图鉴集齐窗口
      view/GmView.ts        # GM 面板（加积分 / 删号）
      config/CardTable.ts   # 卡牌表运行时读取入口
      AuthService.ts        # 登录态、guest id、game_token 本地保存
      GameApi.ts            # game-api 客户端（依赖 IHttpClient）
      GameState.ts          # 金币/图鉴本地存档
      GameConfig.ts         # 数值与配色
      ToyTypes.ts           # 卡池构建（读 CardTable）+ 老卡 Graphics 绘制与兜底
```

花眠兔使用 `assets/bundle/game/art/toys/flower-bunny.png` 透明原图，其他角色由 Graphics 运行时绘制。花眠兔为新增珍藏卡，参与抓取和图鉴收集。图鉴网格、详情大卡和左上角「卡牌」按钮（或键盘 `G`）打开的效果预览，统一使用 `gui/card` 预制体 + `PrefabCard`；预览页可翻页查看整个卡池并切换纸面 / 翡翠 / 全息卡面（详见 [卡片特效验证](./docs/卡片特效-P0验证.md)）。窗口 prefab 承载界面节点和窗口组件。

### Oops Framework

- 框架版本：`extensions/oops-plugin-framework`（GitHub `master`，v2.1.0，Creator 3.8.x）。
- 首次拉取 / 更新：运行 `update-oops-plugin-framework.bat`（Windows）或 `update-oops-plugin-framework.sh`。
- 启动链路：`assets/script/Main.ts`（extends `Root`）→ 加载 `resources/config.json` → 初始化 `oops.res/audio/storage/message/timer/gui` → `Main.run()` 预加载遮罩并打开登录窗口。
- 界面全部通过 `oops.gui` 打开：登录/游戏在 `LayerUI`，图鉴在 `LayerPopUp`，补给/集齐/GM 在 `LayerDialog`；配置见 `game/ui/UIConfig.ts`。
- 本地存储走 `oops.storage`（发布包加密）；`SafeStorage` 会把旧版明文 key 自动迁移到新格式。
- 新增窗口：在 `resources/gui/prefab` 放 prefab，在 `UIConfig.ts` 注册 `UIID`/`UIConfigData`，窗口组件实现 `onAdded(data)` 即可。
- 窗口 prefab 已包含可编辑的节点树（背景、标题、按钮、内容容器）；登录/图鉴/补给/集齐/GM 的静态结构都在 prefab 里，`GameView` 的 HUD（金币/图鉴/GM）和控制栏也在 prefab 里，窗口脚本只绑定数据和回调。机台、玩具、爪子和特效仍由代码运行时绘制。
- 窗口 prefab 由 `tools/gen-prefabs.js` 生成（一次性工具），也可以直接在 Creator 里编辑后保存。

### 卡牌配置表（Excel → JSON）

- 唯一源表：仓库根 `config/tables/Cards.xlsx`，`编号【KEY】` 列是主键。
- 生成工具：`extensions/oops-plugin-excel-to-json`（本地安装，已加入 `.gitignore`）。
- 生成产物：
  - 客户端：`assets/bundle/game/config/game/Cards.json`（按 `client` / `client_no` 裁剪，不含权重；随 game 热更包）
  - 客户端类型：`assets/script/config/TableCards.ts`
  - 服务端：`../backend/src/config/tables/Cards.json`（按 `server` / `server_no` 裁剪，含权重）
- Excel 前 5 行固定为：中文名 / 英文字段名 / 类型 / 服务端标记 / 客户端标记。
  类型支持 `int`、`float`、`string`、`any`；标记只认 `server`、`server_no`、`client`、`client_no`。
- 修改后执行 Creator 菜单 `扩展 → Oops Framework Excel To Json`，或命令行 `npm run table:sync`；
  路径配置在 `settings/v2/extensions/oops-plugin-excel-to-json.json`。
- 运行时通过 `game/config/CardTable.ts` 读取：`await CardTable.load()` 后使用
  `CardTable.get(id)` / `all()` / `enabled()` / `total`。
- 当前两套卡：
  - `classic-01`：原有 9 张占位卡，作为配表加载失败时的内置兜底。
  - `winter-01`：40 张「小冬天_昭和风」卡，图片在
    `assets/bundle/game/art/toys/winter/`，资源名统一为 `01-carrot` 这类英文 slug。
    客户端默认使用这一套（`DEFAULT_CARD_SET`）。

### 平台适配层

游戏层只依赖 `platform/PlatformTypes.ts` 中的接口，不出现 `wx` / `tt` / `fetch`
或平台名字判断：

```text
IPlatform
├─ auth   : IAuthProvider   登录凭证、昵称、登录按钮文案/配色
├─ http   : IHttpClient     POST/GET，统一超时与错误
└─ device : IDeviceService  震动等设备能力
```

- **Strategy**：`WechatPlatform` / `DouyinPlatform` / `WebPlatform` 各自实现 `IPlatform`。
- **Factory + Registry**：`PlatformFactory` 按 `tt → wx → Web` 探测并创建适配器；
  新增平台只需实现 `IPlatform` 并注册，不改登录/网络/UI 代码。
- **Facade**：业务层统一通过 `platform.auth` / `platform.http` / `platform.device` 访问能力。
- **依赖倒置**：`AuthService`、`GameApi` 依赖接口；构造函数可注入替身，便于测试。

登录流程收敛为：`platform.auth.login()` 返回 `{ endpoint, payload }` →
`AuthService` 统一调用 game-api → 保存 `PlayerSession`。按钮文案、配色、图标、
错误文案都由平台适配器提供，`LoginScreen` 不再判断平台。

## 本地构建

完整流程（含热更发布、小游戏上传、检查清单）见 [打包流程](./docs/打包流程.md)。

```bash
# 浏览器预览（调试）
"D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "E:\workspace\TrendyToys\client" \
  --build "platform=web-mobile;debug=true"

# 微信小游戏（开发调试）
"D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "E:\workspace\TrendyToys\client" \
  --build "platform=wechatgame;debug=true"

# 微信小游戏（发布包，当前约 3.5 MB）
"D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "E:\workspace\TrendyToys\client" \
  --build "platform=wechatgame;debug=false"

# 抖音小游戏（发布包，当前约 3.9 MB）
# AppID 已填在 build-config/bytedance-mini-game.json，换账号时再改
"D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "E:\workspace\TrendyToys\client" \
  --build "configPath=E:\workspace\TrendyToys\client\build-config\bytedance-mini-game.json"
```

产物：

- `build/web-mobile`
- `build/wechatgame`（`game.json` 已固定 `deviceOrientation: portrait`）
- `build/bytedance-mini-game`（抖音小游戏）

微信开发者工具 → 导入项目 → 选择 `client/build/wechatgame`。
AppID 已在 Cocos 构建面板配置为项目自己的小游戏 AppID；换机器时重新填自己的 AppID。
申请流程见 [申请微信小游戏 AppID](./docs/微信小游戏AppID申请.md)。

抖音开发者工具 → 导入项目 → 选择 `client/build/bytedance-mini-game`，项目类型选「小游戏」。
抖音登录已接入：`tt.login` → `POST /v1/auth/douyin` → `game_token`；域名与打包细节见
[抖音小游戏打包](./docs/抖音小游戏打包.md)。

微信登录还需要：

- 后端 `game-api` 已配置 `WECHAT_APPID` / `WECHAT_SECRET` 并部署；
- 正式版仍需在微信公众平台 → 开发管理 → 开发设置 → 服务器域名，把
  `GameConfig.apiBaseUrl` 的域名加入 request 合法域名（开发者工具可临时关闭域名校验）。

详见 [微信登录接入](./docs/微信登录接入.md)。

## 客户端 GM 面板（开发用）

游戏右上角常驻一个「GM」按钮（由 `GameConfig.gmEnabled` 控制），面板内：

- **+1000 积分**：有 `game_token` 的平台账号会调用 `/v1/gm/self/points` 增加云端积分，
  同时加本机金币；游客账号只加本机金币。
- **删除自己的账号**：有 `game_token` 的平台账号调用 `/v1/gm/self/delete`，删除云端玩家、
  身份、余额、流水，并清除本机存档；游客账号只清本机存档。删除后回到登录页。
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
__trendytoys.cardGallery() // 打开卡牌效果预览
__trendytoys.unlockAll()   // 解锁当前轮全部图鉴，方便逐张看卡
__trendytoys.logout()      // 清除登录态（下次进入会回登录页）
```

开发期（`GameConfig.gmEnabled`）游戏左上角也有「卡牌」按钮，键盘 `G` 同样可以
打开卡牌效果预览，翻页浏览整个卡池，轻点任意卡放大查看。
`__trendytoys.unlockAll()` 后重新打开图鉴，每张卡都可以点开大卡详情。
验证记录见 [卡片特效-P0验证](./docs/卡片特效-P0验证.md)。

## 热更本地测试（零成本）

先用本机静态服务器模拟 CDN，完整跑通 `version.json → 远程 game 包 → 切默认包`：

```bash
node tools/publish-bundle.js --build build/web-mobile
node tools/dev-cdn.js
# 浏览器打开 http://127.0.0.1:8080/
```

`publish-bundle.js` 从构建产物读取 `config.<hash>.json` 的版本号并生成
`cdn/hotupdate/version.json`；`dev-cdn.js` 同时监听 8080（version.json + Web 主包）
和 8123（远程 bundle），默认读取 `cdn/hotupdate`。
改 prefab/音频后重新构建、再跑一次发布脚本、刷新页面即可验证热更。
`resources/config.json` 顶层 `type` 本地测试用 `dev`，发布前改回 `prod`。

完整说明和免费 CDN 过渡方案见 [本地热更测试](./docs/本地热更测试.md)，
线上部署方案见 [热更新设计](./docs/热更新设计.md)。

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

- Web 端无头浏览器实测（Oops 重建后）：Root/config 加载 → 游客登录 → 抓取、图鉴入册、
  金币结算 → 图鉴窗口开关 → 金币耗尽补给 → GM 加积分 → 切换账号，控制台无脚本错误
- 旧版明文存档迁移实测：旧 `trendytoys.save.v1.<accountId>` 读取后金币/图鉴/轮次保留，
  明文 key 自动删除并改写为 `oops.storage` 格式
- 微信小游戏构建通过：release 3.5 MB，音频资源已打进首包
- 抖音小游戏构建通过：release 3.9 MB；抖音开发者工具模拟器已验证启动、真实抖音登录、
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
