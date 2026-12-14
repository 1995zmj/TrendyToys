# TrendyToys Client

Cocos Creator 3.8.8 + TypeScript + [Oops Framework](https://github.com/dgflash/oops-plugin-framework) 竖屏小游戏客户端。

## 场景与正式页面

Creator 顶部选择 **Current scene**，打开 [main.scene](assets/scenes/main.scene) 预览正式流程。Web 端点击“游客试玩”即可进入大厅。头像和齿轮都可以打开账号面板，退出后回到登录页。

| 页面 | 预制体 | 控制脚本 |
| --- | --- | --- |
| 热更新 | [resources/ui/hotupdate](assets/resources/ui/hotupdate/hotupdate.prefab) | [IslandUpdateView](assets/script/hotupdate/view/IslandUpdateView.ts) |
| 登录 | [game/ui/login](assets/bundle/game/ui/login/login.prefab) | [LoginView](assets/script/game/view/LoginView.ts) |
| 海岛大厅 | [game/ui/home](assets/bundle/game/ui/home/home.prefab) | [HomeView](assets/script/game/view/HomeView.ts) |

热更页随首包加载，Creator 预览直接加载本地 game 包。登录和大厅共用 game 包中的图片，需一起导出和发布。旧版抓娃娃包缺少新页面，首次升级请连同主包重新构建，避免与旧版 CDN 混用。

### 设计与预览

- 在 `client` 下运行 `npm run ui:edit` 启动[界面工坊](../ui-design/README.md)。要更新正式页面，先保存并关闭 Creator 中正在编辑的 Prefab，再双击 [导出到Cocos.bat](../ui-design/导出到Cocos.bat)。[增量导出](../ui-design/ui-export/README.md#增量更新和备份)按设计层 ID 合并，请保留控制脚本用到的节点名和层级。
- `npm run ui:sync` 仅更新 [island-preview.scene](assets/scenes/island-preview.scene) 的布局和图片。该场景模拟切页，显示示例数据，不会登录。勾选 Start At Home 可直接预览大厅。
- [card-effects.scene](assets/scenes/card-effects.scene) 用于[卡牌特效测试](docs/卡牌CSS特效测试场景.md)。两个独立预览场景都不加入正式构建。

## 登录

- 启动先显示登录页，按平台显示对应入口：
  - **微信一键登录**（微信小游戏）：`wx.login` → `POST /v1/auth/wechat` → `game_token`。
  - **抖音一键登录**（抖音小游戏）：`tt.login` → `POST /v1/auth/douyin` → `game_token`。
  - **游客试玩**：生成本机 guest id，不请求服务端。
- 只在首次登录时命名：拿到平台昵称用昵称，拿不到按平台生成「微信玩家xxxx」/「抖音玩家xxxx」；
  之后登录不再改名。
- 登录态（`game_token` / guest id）保存在本机；游客 id 持久化在本机。
- 微信登录需要 `WECHAT_APPID` / `WECHAT_SECRET`，抖音登录需要 `DOUYIN_APPID` / `DOUYIN_SECRET`，
  都只放后端环境变量并部署 `game-api`。微信步骤见
  [微信登录接入](./docs/微信登录接入.md)，抖音见 [抖音小游戏打包](./docs/抖音小游戏打包.md)。

## 操作与界面

- 登录成功后进入海岛大厅。昵称来自当前会话。体力、金币、订单和玩法尚未接入，入口会提示状态。协议正文尚未提供，当前展示游客身份说明。
- 微信 / 抖音小游戏、Web 均可运行；安全区按 `sys.getSafeAreaRect()` 自动留边
- 卡片特效验证：用 Creator 打开 `assets/scenes/card-effects.scene` 预览纸面 / 翡翠 / 全息等卡面，
  不依赖登录、热更或后端

## 项目结构

```text
extensions/
  oops-plugin-framework/    # Oops Framework 插件（GitHub master）
  oops-plugin-excel-to-json/# Excel 配表插件（本地安装，gitignored）
assets/
  scenes/
    main.scene              # Root（game/gui 分层 + Main）
    island-preview.scene    # 设计稿预览，不处理账号
    card-effects.scene      # 卡片特效验证场景（独立于 Main）
  resources/
    config.json             # Oops 游戏配置 + GUI 层级
    ui/hotupdate/           # 热更启动页和独立图片
    hotupdate/prefab/       # 原热更启动页
    card-effects/           # 特效测试卡面、贴图与 shader
  bundle/game/
    audio/                  # click/drop/clunk/coin/win/fail 短音效
    common/prefab/mask      # 弹窗遮罩（框架层使用）
    config/game/Cards.json  # 卡牌表（由 Excel 生成）
    ui/login/               # 海岛登录页
    ui/home/                # 海岛大厅
  script/
    Main.ts                 # extends Root，注册 UIConfig 并打开登录窗口
    SafeStorage.ts          # oops.storage 封装 + 旧明文存档迁移
    effects/                # CardCssCard / CardCssEffectLab（卡片 CSS 特效）
    platform/               # 平台适配层（业务层只依赖接口）
      Platform.ts           # 门面：导出 IPlatform 单例与能力接口
      PlatformTypes.ts      # IAuthProvider / IHttpClient / IDeviceService
      PlatformFactory.ts    # 平台注册与探测（抖音 → 微信 → Web）
      MiniGamePlatform.ts   # 微信/抖音公共基类
      WechatPlatform.ts     # 微信登录（wx.login）
      DouyinPlatform.ts     # 抖音登录（tt.login / anonymousCode）
      WebPlatform.ts        # Web：fetch + 游客
      HttpClients.ts        # wx/tt.request 与 fetch 适配
    hotupdate/              # 热更检查、远程包下载与启动页
    game/
      ui/UIConfig.ts        # UIID + UIConfigData（窗口层级/预制路径）
      ui/UiKit.ts           # Label/Graphics/糖果按钮/补间工具
      ui/PrefabButton.ts    # 预制体按钮组件（绘制/按下缩放/回调）
      view/LoginView.ts     # 登录页：平台一键登录 / 游客试玩
      view/HomeView.ts      # 大厅与账号面板
      view/IslandPage.ts    # 画面适配、按钮和提示
      AuthService.ts        # 登录态、guest id、game_token 本地保存
      GameApi.ts            # game-api 客户端（依赖 IHttpClient）
      GameConfig.ts         # API 地址与配色
```

### Oops Framework

- 框架版本：`extensions/oops-plugin-framework`（GitHub `master`，v2.1.0，Creator 3.8.x）。
- 首次拉取 / 更新：运行 `update-oops-plugin-framework.bat`（Windows）或 `update-oops-plugin-framework.sh`。
- 启动链路：`assets/script/Main.ts`（extends `Root`）→ 加载 `resources/config.json` → 初始化 `oops.res/audio/storage/message/timer/gui` → `Main.run()` 检查热更后打开登录窗口。
- 正式页面通过 `oops.gui` 打开，配置见 `game/ui/UIConfig.ts`。
- 本地存储走 `oops.storage`（发布包加密）；`SafeStorage` 会把旧版明文 key 自动迁移到新格式。
- 业务窗口放在 `bundle/game/ui/<页面名>/`，在 `UIConfig.ts` 注册。页面脚本在运行时绑定，设计预制体可独立导出。

### 卡牌配置表（Excel → JSON，工具链保留）

- 唯一源表：仓库根 `config/tables/Cards.xlsx`，`编号【KEY】` 列是主键。
- 生成工具：`extensions/oops-plugin-excel-to-json`（本地安装，已加入 `.gitignore`）。
- 生成产物：
  - 客户端：`assets/bundle/game/config/game/Cards.json`（按 `client` / `client_no` 裁剪，不含权重）
  - 客户端类型：`assets/script/config/TableCards.ts`（`npm run table:sync` 时生成，当前未提交）
  - 服务端：`../backend/src/config/tables/Cards.json`（按 `server` / `server_no` 裁剪，含权重）
- Excel 前 5 行固定为：中文名 / 英文字段名 / 类型 / 服务端标记 / 客户端标记。
  类型支持 `int`、`float`、`string`、`any`；标记只认 `server`、`server_no`、`client`、`client_no`。
- 修改后执行 Creator 菜单 `扩展 → Oops Framework Excel To Json`，或命令行 `npm run table:sync`；
  路径配置在 `settings/v2/extensions/oops-plugin-excel-to-json.json`。
- 玩法移除后，客户端不再加载卡表（`CardTable` / `ToyTypes` 已删除），配表产物先留在仓库备用。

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

## 已验收

- Web 端：Root/config 加载 → 游客登录 → 登录页交互正常，控制台无脚本错误
- 微信真实登录已联调通过：`wx.login → game-api → game_token`，CloudBase MySQL 自动创建玩家
- 抖音开发者工具：启动、真实抖音登录、游客登录
- 微信 / 抖音小游戏构建通过，已用项目自己的小游戏 AppID
- 竖屏 750 设计宽，FIXED_WIDTH 自适应高度 + 安全区（登录页同样处理安全区）

> AppID 填在 Cocos 构建面板（`profiles/` 已被 `.gitignore` 忽略）。换机器开发时，
> 在构建面板重新填自己的 AppID 即可，构建产物里的 `project.config.json` 会自动更新。

## 下一步

- 用 `card-effects.scene` 选定卡面特效方案，再接入新的玩法界面
- 新玩法确定后恢复卡表加载与账号存档
- 接入服务端 session/积分结算（登录 token 已经拿到）
- 开放数据域好友排行榜、分享卡片
