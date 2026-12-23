# TrendyToys Client

Cocos Creator 3.8.8 + TypeScript + [Oops Framework](https://github.com/dgflash/oops-plugin-framework) 竖屏小游戏客户端。

## 初始化开发环境

准备 Node.js 24（含 npm）和 Git。首次拉取项目后，关闭 Creator，在仓库根目录执行以下命令。Windows 也可双击 [init.bat](init.bat)，macOS 和 Linux 可运行 `sh client/init.sh`。

```sh
npm --prefix client run init
```

初始化会检查游戏资源包、配表路径和[业务工作簿](#oops-通用配表)，创建缺少的输出目录，按锁文件安装依赖。框架、热更配置生成器和 Excel 插件按 [plugins.json](tools/plugins.json) 中的提交安装，下载失败会依次尝试备用仓库。框架使用上游的编译产物，[补丁](tools/patches/)关闭了编辑器启动时的设备统计上报。热更插件按目标平台生成配置。Excel 插件应用兼容补丁后重新编译，支持当前工作簿的 XML 命名空间和异步导出。

- 看到“客户端环境已就绪”后，用 Creator 打开 `client`。初始化不会自动导表、改动业务工作簿或跟踪远端最新版本。
- 等 Creator 完成资源导入后，运行 `npm --prefix client run typecheck` 检查客户端源码。命令使用 Oops 框架锁定的 TypeScript，跳过声明文件内部检查，仍会校验源码对引擎接口的调用。若找不到 `db://timeline-runtime/index`，在 Creator 的「扩展 → 扩展管理器 → 项目」中确认已启用 `timeline-runtime`，重新打开工程让 Creator 更新 `temp/tsconfig.cocos.json`。
- 可以重复运行。对于旧版 Git 安装的框架，只有两个入口文件都没有本地改动时，脚本才会应用关闭设备统计上报的补丁。版本、补丁、依赖或编译产物不匹配时会提示处理，保留原目录。
- 升级时，维护者先更新清单中的完整提交号和对应补丁。拉取变更后关闭 Creator，在仓库根目录运行 `npm --prefix client run plugins:update`。脚本只替换校验未通过的插件，每个插件先在临时目录安装验证，再把原目录完整备份到 `client/.oops-backups/`。有本地改动时可从备份中取回。
- 运行 `npm --prefix client test` 执行全部客户端回归测试。初始化测试使用离线 Git 仓库，游戏测试使用本地数据和模拟的引擎、网络边界。

## 自动选择游戏服务器

完成客户端初始化后，先按[服务端说明](../backend/README.md#本地-postgresql)初始化本地 PostgreSQL。双击 [backend/start.bat](../backend/start.bat) 或在仓库根目录执行 `npm --prefix backend run dev` 并保持进程运行。打开 [本机就绪检查](http://127.0.0.1:9000/readyz)，确认返回 `ready` 后再从 Creator 预览。开发服重启后保留数据，预览无需启动热更 CDN。

| 运行方式 | 使用的配置 | 游戏 API |
| --- | --- | --- |
| Creator 浏览器或模拟器预览 | `dev` | `http://127.0.0.1:9000` |
| Web 构建勾选「调试模式」或 `debug=true` | `test` | Web 站点同源的 `/game-api` |
| 微信、抖音小游戏调试包 | `test` | 构建前需单独配置 HTTPS 网关和热更地址 |
| Creator 构建时关闭「调试模式」或 `debug=false` | `prod` | 待部署的正式网关 |

预览优先使用 `dev`。已构建的 Web 包即使从本机打开，也按构建选项选服。微信和抖音开发者工具加载的同样是构建包。三套环境各自保存本地账号数据。`test` 沿用旧测试包的存储键。更换测试网关后，在新域名或独立浏览器配置下验收游客登录，避免带入旧服凭证。

客户端只调用游戏 API。本机和测试服均由 Node.js 服务直连各自的 PostgreSQL。按[私有部署说明](../deploy/README.md)配置后，双击 [start-test.cmd](../deploy/start-test.cmd)，等待 `Private test ready`，在本机[打开测试客户端](http://127.0.0.1:17890/trendytoys/app/)。预览固定使用 `127.0.0.1:17890`。启动时校验本机静态文件与云端发布版本一致，随后由本机提供页面和热更资源，通过 Workbench CLI 向测试服发送 API 请求。详见 [Web 测试部署](docs/Web测试部署.md)。微信和抖音需按实际 HTTPS 域名更新白名单并重新构建。

[配置文件](assets/resources/config.json)顶层的 `type` 供 Oops 启动使用，无需手改。[选服逻辑](assets/script/GameEnvironment.ts)在登录和热更前应用环境配置。可从控制台的 `[Environment]` 日志核对环境和游戏网关。

正式服尚未部署，`config.prod.httpServer` 留空。正式包构建和启动都会校验该地址，要求使用独立的 HTTPS 网关。空地址、回环地址和与测试服同域名的网关都无法通过。游戏网关与热更 CDN 分开配置，详见[打包流程](docs/打包流程.md)。

## 自定义 Timeline 运行时

客户端使用 [timeline-runtime](extensions/timeline-runtime/README.md) 作为项目扩展，公开入口为 `db://timeline-runtime/index`。其他 Cocos 工程可以直接复制整个插件目录到自己的 `extensions/` 下，或解压发行包。示例和安装步骤见插件说明。

在仓库根目录运行 `npm --prefix client run test:timeline` 测试插件，运行 `npm --prefix client run pack:timeline` 生成 `dist/timeline-runtime/` 下的版本化 ZIP。测试使用 Node.js 24，打包使用支持 ZIP 的 bsdtar，Windows 下调用 `tar.exe`。[时间轴编辑器](../timeline-editor/README.md) 单独运行。

## 场景与正式页面

Creator 顶部选择 **Current scene**，打开 [main.scene](assets/scenes/main.scene) 预览正式流程。Web 端点击「游客登录」，连接游戏服务器并登录成功后进入大厅。头像和齿轮都可以打开账号面板，退出后回到登录页。

| 页面 | 预制体 | 控制脚本 |
| --- | --- | --- |
| 月潮星愿热更新 | [resources/ui/hotupdate](assets/resources/ui/hotupdate/hotupdate.prefab) | [HotUpdateView](assets/script/hotupdate/view/HotUpdateView.ts) |
| 月潮星愿登录页 | [game/ui/login](assets/bundle/game/ui/login/login.prefab) | [LoginView](assets/script/game/view/LoginView.ts) |
| 月潮星愿大厅 | [game/ui/home](assets/bundle/game/ui/home/home.prefab) | [HomeView](assets/script/game/view/HomeView.ts) |
| 我的积分 | [game/ui/points](assets/bundle/game/ui/points/points.prefab) | [PointsView](assets/script/game/view/PointsView.ts) |
| 积分兑换清单 | [game/ui/exchange](assets/bundle/game/ui/exchange/exchange.prefab) | [ExchangeView](assets/script/game/view/ExchangeView.ts) |
| 公共弹窗 | [game/ui/shared/dialog](assets/bundle/game/ui/shared/dialog/CommonDialog.prefab) | [CommonDialog](assets/script/game/ui/CommonDialog.ts) |

启动时先打开首包里的月潮星愿热更页，登录页加载并绑定完成后才关闭。Creator 预览、关闭热更或未配置 `versionUrl` 时，跳过版本检查，直接加载构建指定的 `game` 包。若构建使用远程分包，仍可能需要联网。

检查版本和加载默认包时只显示状态与移动的星光。发现新版本后点击「立即更新」，下载进度按界面和音效的资源项加权计算。资源或登录页加载失败可点「重新加载」，客户端版本过低时点「重新检查」。详见[热更新设计](docs/热更新设计.md)。

发布时需同步构建主包与 `game` 包，并按[打包流程](docs/打包流程.md)设置匹配的最低客户端版本。`game` 包包含 `WishRole`、`WishSkin`、`WishScene`、`WishPool`、`WishReward` 和 `PointsExchange` 六张配表，以及登录、大厅、我的积分、积分兑换清单、公共弹窗、祈愿图鉴和通用场景预制体。[ui/shared](assets/bundle/game/ui/shared/) 包含登录和大厅共用的 5 张图，以及 `dialog/` 下的 6 张公共弹窗图。

### 打开与关闭页面

在 [UIAssets.ts](assets/script/game/ui/UIAssets.ts) 中登记页面 ID、包名、预制体和预加载依赖，热更校验也复用这份清单。在 [UIConfig.ts](assets/script/game/ui/UIConfig.ts) 中绑定层级和 View。`Main.initGui()` 调用 `Pages.init(UIConfigData)` 完成注册。页面内需要资源路径时直接导入 UIAssets，避免反向依赖 View 注册表。

[Pages](assets/script/game/ui/Pages.ts) 通过 Oops 打开节点。预制体自带的 View 由 Oops 调用 `onAdded(data)`，纯节点预制体则由 Pages 挂载并初始化 View。参数按页面 ID 推导。

```ts
await Pages.open(UIID.HotUpdate);
await Pages.open(UIID.Login, {
    auth: this.auth,
    dialog: CommonDialog.scope(),
    enter: session => this.showHome(session),
});
Pages.close(UIID.HotUpdate);
```

新增页面只需增加 `UIID` 和对应配置，并在 View 实现 `onAdded(data)`，成功返回 `true`。重新导出设计不需要手工补挂脚本。此类页面使用 `Pages.open`，直接调用 `oops.gui.open` 不会自动挂载 View。在仓库根目录运行 `node --test client/tools/pages.test.cjs` 验证页面入口的加载和失败处理（Node.js 24）。

### 复用公共弹窗

[CommonDialog.prefab](assets/bundle/game/ui/shared/dialog/CommonDialog.prefab) 登记在 Oops `PopUp` 层。预制体挂载了 `CommonDialog`、输入拦截组件和三个 `GameButton`，由 `GameComponent.setButton(false)` 按 `primary`、`secondary` 和 `close` 绑定点击处理。旧包中缺少的组件仍可动态补齐。发布新预制体时请同步更新主包，旧版弹窗脚本要求初始化时节点已有父节点。

登录和大厅分别使用 `CommonDialog.scope()`。离开页面时调用该对象的 `close()` 会撤销本页未完成的请求，不会影响其他页面刚打开的提示。全局提示也可以直接使用下列静态方法。

```ts
CommonDialog.show('提示', '领取成功');
CommonDialog.show('确认兑换', '消耗 100 金币兑换道具？', [['兑换', () => exchange()], ['取消']]);
CommonDialog.showContent('更多功能', menuNode);
```

按钮回调可以返回 Promise。等待期间防止重复点击，成功后关闭原弹窗。回调打开下一层提示时，新提示保持可见。自定义内容节点在关闭或切换时隐藏并归还原父节点。遮罩阻止点击穿透。

### 设计与预览

以下为早期 Cocos Creator 3.8.8 Web Mobile 构建的布局截图，登录按钮和余额以当前客户端为准。

[竖屏登录](docs/月潮星愿/login-portrait.png) · [横屏登录](docs/月潮星愿/login-landscape.png) · [长屏登录](docs/月潮星愿/login-tall.png) · [微信入口模拟](docs/月潮星愿/login-wx.png) · [抖音入口模拟](docs/月潮星愿/login-tt-wide.png)

[竖屏大厅](docs/月潮星愿/cocos-portrait.png) · [横屏大厅](docs/月潮星愿/cocos-landscape.png) · [长屏大厅](docs/月潮星愿/cocos-tall.png)

- [UI 资源库](../ui-design/index.html) 按主题和页面收纳[设计源与定稿切图](../ui-design/README.md)。导入工具直接读取 `ui-design/themes/moontide/`。三页一起更新时，在 `ui-design` 运行 `npm run export:cocos`。
- [热更新预览](../ui-design/themes/moontide/pages/hotupdate/index.html) 可切换检查、确认、下载、失败和版本提示。单独同步热更新时，在 `client` 运行 `npm run ui:hotupdate`。首次使用请在 `ui-design` 下用 Node.js 20.9 以上执行 `npm ci`。11 张启动贴图全部放在 [首包目录](assets/resources/ui/hotupdate/moontide/)，修改后需重建主包。
- 单页更新时，在 `client` 运行 `npm run ui:login` 同步[登录页](../ui-design/themes/moontide/pages/login/README.md)的 [3 张专属图](assets/bundle/game/ui/login/moontide/)，或运行 `npm run ui:home` 同步[主界面](../ui-design/themes/moontide/pages/home/README.md)的 [49 张专属图](assets/bundle/game/ui/home/moontide/)及公共弹窗。单独更新弹窗用 `npm run ui:dialog`。
- 运行前保存并关闭正在编辑的预制体。有改动时，生成器把旧预制体备份到 `ui-design/dist/backups/`，手工改动不会自动合并。
- 登录和大厅在 `Layout/HUD` 下按按钮分组，可逐层编辑图标、文字和角标。大厅的 `MoreMenu` 保存六宫格入口，运行时由弹窗内容区展示。
- [节点绑定](tools/README.md#节点绑定)随热更新、登录、大厅和祈愿预制体一同生成。在 Creator 手动编辑后保存并关闭预制体，进入 `client` 运行 `npm run ui:bindings:check` 检查引用。运行 `npm run ui:bindings` 可仅同步绑定并保留手工排版。只同步首包启动页用 `npm run ui:bindings -- hotupdate`。
- 在 `client` 运行 `npm run ui:sync` 仅生成离线预览，不修改客户端。打开 `ui-design/dist/moontide/pages/<id>/index.html` 浏览切图，打开同级 `rebuild.html` 查看组装。复制时保留整个 `moontide/` 目录及其中的 `shared/`。
- [card-effects.scene](assets/scenes/card-effects.scene) 用于[卡牌特效测试](docs/卡牌CSS特效测试场景.md)，不加入正式构建。

## 登录

- `Main.run()` 在 Root 加载配置后向 `AuthService` 注入平台登录、[NetworkManager](assets/script/network/NetworkManager.ts) 和 SafeStorage。网关和请求超时取自[自动选择的环境](#自动选择游戏服务器)中的 `httpServer` 和 `httpTimeout`（毫秒）。
- 只有确认本机没有凭证才自动建号。读取异常时重试原账号。凭证损坏或服务端返回 `GUEST_CREDENTIAL_INVALID` 时，玩家可取消或确认新建。新账号登录响应校验通过后才替换原凭证。

- 资源就绪后，登录页按平台显示对应入口。
  - **微信一键登录**（微信小游戏）：`wx.login` → `POST /v1/auth/wechat` → `game_token`。
  - **抖音一键登录**（抖音小游戏）：`tt.login` → `POST /v1/auth/douyin` → `game_token`。
  - **游客登录**。`POST /v1/auth/guest` 创建或复用服务端玩家，返回 `game_token` 和账号库存。首次登录后本机保存 `guest_key`，供下次登录使用。
- Creator 预览和发布包都需要联网登录。连接失败或游客接口未开放时，登录页显示原因，可在服务恢复后重试。
- 只在首次登录时命名：拿到平台昵称用昵称，拿不到按平台生成「微信玩家xxxx」/「抖音玩家xxxx」；
  之后登录不再改名。
- 本机保存登录令牌 `game_token`。未绑定时退出登录会清除会话并保留游客凭证。清除本机存储后再次游客登录会创建新账号。旧版客户端生成的 guest id 不能用作游客凭证。
- **绑定游客账号**。游客登录后，在大厅点头像或设置，选择「绑定微信」或「绑定抖音」并确认。小游戏只支持绑定当前平台，网页版暂不支持绑定。绑定成功后立即使用新令牌和返回的库存，玩家 ID、昵称、积分、收藏和保底进度都保留。旧游客凭证失效。换设备后用同一平台账号登录同一小游戏即可找回角色。
- 若平台已有角色，绑定会被拒绝，两个账号保持独立。直接从登录页一键登录可能创建独立角色，本机有游客凭证时会先提示。详见[绑定规则和验收](../backend/README.md#从游客升级为平台账号)。
- 微信登录需要 `WECHAT_APPID` / `WECHAT_SECRET`，抖音登录需要 `DOUYIN_APPID` / `DOUYIN_SECRET`，
  都只放后端环境变量并部署 `game-api`。微信步骤见
  [微信登录接入](./docs/微信登录接入.md)，抖音见 [抖音小游戏打包](./docs/抖音小游戏打包.md)。

## 操作与界面

游客、微信和抖音登录后，大厅昵称下方、账号面板和背包显示运营积分。登录和绑定从 `data.player.balance` 读取积分。大厅顶部、背包和祈愿页共用服务端返回的物品库存。

点大厅昵称下方的「积分」或背包里的「积分明细」，打开「我的积分」。页面通过 `GET /v1/points/history` 查询本人的流水，按最新在前每页显示 5 笔。列表只显示变动类型、设备本地时间和增减值。点该笔「详情」查看精确到秒的时间、变动前后余额、流水号和玩家可见的原因。长原因可滚动阅读，点「返回明细」回到原页。

玩家接口只提供公开原因 `reason`。后台内部备注不会下发。旧记录的说明未经区分，按内部备注保留，客户端和其他缺少公开原因的记录一样显示「未提供公开原因」。

翻页时顶部仍显示当前积分。点「刷新」或切回前台会回到最新页。翻页失败时可点「重试」继续上一次查询。

在「我的积分」点「兑换清单」，打开独立的只读页面。顶部显示当前积分，下方按[兑换配表](#积分兑换清单)每页展示 6 张奖品卡片，竖屏两列、横屏三列。卡片显示奖品图、名称、每份数量、所需积分和积分差额。余额未知时状态显示「—」。

点卡片或「详情」可看大图和奖品介绍，长文可上下滑动。用「上一件」「下一件」可跨页浏览。点「收起详情」或右上角关闭按钮回到当前奖品所在页，再关闭清单回到原来的积分明细。浏览清单不会扣除积分或发放物品。大厅「商店」保留给游戏内商店。

登录未返回库存、在大厅切回前台、点头像或设置、点资源余额或打开背包时，客户端通过 `GET /v1/inventory` 同步 `data.balance` 和 `data.inventory`。积分为零显示「积分 0」，尚未获取到时显示「积分 —」。刷新失败或祈愿只返回库存时保留已有积分。库存未同步时资源栏显示「—」，库存中缺少某项表示数量为 0。

- 点余额或背包查看账号库存，点「祈愿」或「图鉴」查看皮肤。工坊、交付订单、开包和领奖等功能暂未开放。点击眼睛隐藏界面，再点画面恢复。
- 微信 / 抖音小游戏、Web 均可运行。通过 Oops `DeviceUtil.getSafeAreaRect()` 获取安全区，背景和遮罩铺满画布。
- 卡片特效验证：用 Creator 打开 `assets/scenes/card-effects.scene` 预览纸面 / 翡翠 / 全息等卡面，
  不依赖登录、热更或后端

## 项目结构

```text
extensions/
  oops-plugin-framework/    # Oops Framework，由 init 安装
  oops-plugin-hot-update/   # 热更配置生成器，由 init 安装
  oops-plugin-excel-to-json/ # Excel 配表插件，由 init 安装
assets/
  scenes/
    main.scene              # Root（game/gui 分层 + Main）
    card-effects.scene      # 卡片特效验证场景（独立于 Main）
  resources/
    config.json             # Oops 游戏配置 + GUI 层级
    ui/hotupdate/           # 热更启动页和独立图片
    card-effects/           # 特效测试卡面、贴图与 shader
  bundle/game/
    audio/                  # click/drop/clunk/coin/win/fail 短音效
    common/prefab/          # Oops 弹窗遮罩、短提示和淡入淡出动画
    config/game/            # Oops 导出的角色、皮肤、场景、奖池、奖品表
    portraits/              # 图鉴资源 UUID、构建依赖索引和通用场景模板
    ui/login/               # 登录预制体和 moontide/ 下的 3 张专属图
    ui/home/                # 大厅预制体和 moontide/ 下的 49 张专属图
    ui/shared/              # 跨页面控件图、dialog/ 下的公共弹窗及切图
  script/
    config/                 # Oops 生成的 TableWish*.ts 表类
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
    network/
      NetworkManager.ts     # 游戏请求、Oops 远程 JSON、超时与错误处理
      OopsChannels.ts       # Oops NetManager 推送通道与会话清理
    hotupdate/              # 热更检查、远程包下载与启动页
    game/
      ui/UIAssets.ts        # UIID 与共享资源清单
      ui/UIConfig.ts        # 窗口层级与 View 注册
      LoginPresenter.ts     # 登录方式选择、失败处理、重试和进入大厅
      bindings/             # 从预制体和字段清单生成的 Cocos 引用组件
      ui/UiKit.ts           # 颜色、文本与卡片特效预览绘制
      ui/BaseView.ts        # Oops GameComponent、尺寸监听和页面快捷方法
      ui/ViewNodes.ts       # 按相对路径查找必需节点和组件
      ui/ViewLayout.ts      # 安全区、横竖屏、背景裁切和原画模式
      ui/AdaptiveLayout.ts  # 按节点引用切换竖屏原值和横屏排版
      ui/Toast.ts           # Oops 短提示与资源可用性检查
      ui/GameButton.ts      # Oops UIButton 和动态按钮绑定
      ui/GameAudio.ts       # 从 game 分包取音效并交给 oops.audio 播放
      view/PlayerViewModel.ts  # 大厅和图鉴共用的 Oops MVVM 展示数据
      view/LoginView.ts     # 登录页布局、按钮和状态展示
      view/HomeView.ts      # 大厅与账号面板
      wish/WishRoster.ts    # 按角色、皮肤、场景三张表组装图鉴
      wish/WishApi.ts       # 祈愿接口与响应校验
      wish/AccountWish.ts   # 同步奖池、库存、保底和恢复未确认订单
      view/WishStage.ts     # 祈愿与图鉴交互
      view/WishLayout.ts    # 沿用大厅坐标系，适配立绘与结算页
      AuthService.ts        # 登录、绑定、游客凭证和会话库存
      GameConfig.ts         # 界面配色
```

### Oops Framework

- 框架安装在 `extensions/oops-plugin-framework`。旧的 `update-oops-plugin-framework.bat` 和 `.sh` 入口均转到[初始化开发环境](#初始化开发环境)。
- `Root` 加载 `resources/config.json` 并初始化 `oops.res/audio/storage/message/timer/gui`。随后 `Main.run()` 把打开登录页的回调传给 `HotUpdateManager.run()`，由管理器控制启动页的显示与关闭。
- 正式页面通过 `oops.gui` 打开，配置见 `game/ui/UIConfig.ts`。
- 本地存储走 `oops.storage`（发布包加密）；`SafeStorage` 会把旧版明文 key 自动迁移到新格式。
- 业务窗口放在 `bundle/game/ui/<页面名>/`，在 `UIAssets.ts` 声明资源，`UIConfig.ts` 注册 View。登录和大厅预挂绑定组件，Oops 打开窗口时挂载 View。公共弹窗在导出时写入脚本。

#### 页面与会话

- 热更新、登录、大厅、祈愿和图鉴以竖屏为主。每个预制体只有一个 `Layout`，编辑器默认显示竖屏。切换方向时 [AdaptiveLayout](assets/script/game/ui/AdaptiveLayout.ts) 只更新布局差异。下载进度、按钮监听、MVVM、立绘、抽取进度和当前选项都保留。大厅公告与横屏专属入口由组件控制显隐。
- 页面通过 `BaseView.requireBinding` 读取并缓存[生成的绑定组件](assets/script/game/bindings/)。热更新预制体和贴图放在首包 `resources`，加载 `game` 前即可显示。祈愿、图鉴和结算共用一个预制体，按功能各持一组引用。运行时克隆的头像、按需加载的星门和其他独立组件继续使用 [ViewNodes](assets/script/game/ui/ViewNodes.ts) 从各自的根节点查找。
- 每次打开登录页时，`Main` 为本次登录创建独立的 `CommonDialog.scope()`。`LoginPresenter` 根据登录结果决定重试、提示绑定或确认新建账号，弹窗仍由 Oops 的 PopUp 层显示。`LoginView` 在 Oops 的 `onBeforeRemove` 回调中释放 Presenter，避免迟到的请求重新弹窗或进入大厅。
- 游客和平台账号都通过 `WishApi` 和 `NetworkManager` 调用[服务端祈愿接口](../backend/README.md#皮肤祈愿)。`AccountWish` 只提交奖池编号、版本、抽数和请求编号。服务端负责扣费、发奖与保底，客户端收到结果后更新会话库存和 Oops MVVM，再播放揭晓动画。
- 大厅和祈愿共用一个 [PlayerViewModel](assets/script/game/view/PlayerViewModel.ts)。首次绑定时读取同一份展示值，收到新库存后由 `oops.mvvm` 更新对应的余额和卡包数量。
- `GameComponent.load` 管理随大厅销毁的祈愿预制体。关闭大厅时，`PlayerViewModel.dispose()` 解除数据绑定并移除本次会话的标签。子类重写 `onDestroy` 时调用 `super.onDestroy()`，让框架清理消息和资源。需要在切换皮肤时立刻释放的 UUID 资源仍由图鉴按使用时间管理。
- 设计稿导出的普通按钮使用 `bindButton`，由 Oops 处理防连点。登录、绑定等异步操作仍会禁用按钮直至请求结束。图鉴滑动选项保留连续操作。图鉴的短提示使用 `oops.gui.toast`，旧包缺少提示预制体时显示已有的公共弹窗。

### Oops 通用配表

完成[初始化](#初始化开发环境)后，在 [config/tables](../config/tables/) 的工作簿中维护数据。每个工作簿只读取第一张工作表，保留前五行 Oops 表头，从第 6 行开始编辑。

| 工作簿 | 维护内容 |
| --- | --- |
| [WishRole.xlsx](../config/tables/WishRole.xlsx) | 角色编号、顺序、名称、称号和简介 |
| [WishSkin.xlsx](../config/tables/WishSkin.xlsx) | 完整皮肤编号、启用状态、星级、立绘动作和显示范围 |
| [WishScene.xlsx](../config/tables/WishScene.xlsx) | 按完整皮肤编号关联场景，设置循环动作、背景、取景或时间轴 |
| [WishPool.xlsx](../config/tables/WishPool.xlsx) | 奖池名称和开关、消耗资源、单价、北京时间起止点、保底抽数和最低星级 |
| [WishReward.xlsx](../config/tables/WishReward.xlsx) | 每个奖池的皮肤编号和权重，奖池编号与皮肤编号共同作为主键 |
| [Resource.xlsx](../config/tables/Resource.xlsx) | 普通资源编号和名称，包括体力、金币、星钻、卡包、玩偶和卡片 |
| [PlayerInit.xlsx](../config/tables/PlayerInit.xlsx) | 建号时赠送的物品编号和数量 |
| [PointsExchange.xlsx](../config/tables/PointsExchange.xlsx) | 兑换清单的顺序、物品、展示名称、每份数量、所需积分、显示开关和奖品介绍 |

前五行依次为中文名、英文字段名、类型、服务端标记和客户端标记。主键的中文名含 `【KEY】`，类型支持 `int`、`float`、`string`、`any`。用 `server` / `server_no` 和 `client` / `client_no` 控制各端字段。

`Resource.xlsx` 和 `PlayerInit.xlsx` 只导出到服务端。普通资源编号用英文字母开头，最长 55 位，后续可用字母、数字、下划线和短横线。编号直接填 `gem` 等名称，导表时会为数据库编号添加 `resource.` 前缀。`points` 为运营积分保留，`char` 加六位数字的编号由皮肤表维护。

保存后双击[导出配表.bat](../config/导出配表.bat)，批处理会先检查初始化环境再导出。已初始化的项目也可在仓库根目录执行全量导出。

```sh
npm --prefix client run table:sync
```

Creator 菜单「Oops Framework → 框架工具 → Excel转Json与Ts」调用同一导表脚本，启动 Creator 的环境需能找到 Node.js 24。客户端的 `table:player-init`、`table:wish` 和 `ui:wish` 也会处理全部工作簿。

导出工具按[配置](settings/v2/extensions/oops-plugin-excel-to-json.json)调用 Oops 插件，校验编号、资源、费用、时间、权重和保底条件，并同步以下产物。

- 客户端的[图鉴、奖池和兑换清单配表](assets/bundle/game/config/game/)和[表类](assets/script/config/)，以及祈愿预制体、图鉴资源目录和构建索引。
- [网页预览数据](../ui-design/themes/moontide/shared/wish/roster.js)。导表工具复用客户端的 [WishRoster](assets/script/game/wish/WishRoster.ts) 在内存中组装图鉴，供网页预览和资源校验使用。
- [服务端表目录](../backend/src/config/tables/)包含 `Resource.json`、`PlayerInit.json`、`WishPool.json`、`WishReward.json` 和 `WishSkin.json`。导表还会根据 `Resource.xlsx` 和 `WishSkin.xlsx` 生成 [PostgreSQL 物品目录 SQL](../backend/database/seeds/003_player_resources.sql)，只补齐缺失物品。导表不会执行 SQL 或发布服务。

### 积分兑换清单

在 [PointsExchange.xlsx](../config/tables/PointsExchange.xlsx) 第 6 行起，每行填写一份兑换物品。初始六项的数量、积分和介绍为示例，可按需要修改。

| 列 | 填写规则 |
| --- | --- |
| A 顺序 | 唯一正整数，从小到大排列。可在 10 和 20 之间插入 15。 |
| B 物品编号 | 填 `Resource` 的资源编号或 `WishSkin` 已启用的皮肤编号。没有专属图标时使用礼盒。 |
| C 展示名称 | 清单中显示的名称。同一物品可配置多档数量和价格。 |
| D 每份数量、E 所需积分 | 都填 1 至 4,294,967,295 的整数。积分按整份计算。 |
| F 显示 | 1 显示，0 隐藏。全部隐藏或清空数据行时显示「暂无可兑换奖品」。 |
| G 奖品介绍 | 展开后显示的说明，可填写具体内容、外观或用途。留空时自动展示名称和每份数量。 |

保存后双击[导出配表.bat](../config/导出配表.bat)，确认输出的展示项数，等待 Creator 刷新后重新预览。清单只导出到客户端 [PointsExchange.json](assets/bundle/game/config/game/PointsExchange.json)。打开清单、点「刷新」或在清单页回到前台时，客户端通过 `GET /v1/inventory` 同步余额，保留当前清单页码。

### 新玩家初始资源

[PlayerInit.xlsx](../config/tables/PlayerInit.xlsx) 只配置新玩家获赠的物品。目前建号赠送体力 80、金币 10000、星钻 1600 和卡包 3。可抽但不赠送的皮肤无需填入此表。

1. 保留前 5 行表头，第 5 行各列均保留 `client_no`。从第 6 行开始，A 列填 [Resource.xlsx](../config/tables/Resource.xlsx) 中的普通资源编号，或 [WishSkin.xlsx](../config/tables/WishSkin.xlsx) 中已启用的完整皮肤编号。B 列名称方便核对，导出时按物品目录同步。
2. C 列填非负整数。要送一套「霜蓝剑阵」，就增加一行 `char001001`、`霜蓝剑阵`、`1`。取消赠送可删行或填 0。只保留表头时，新玩家以空库存开始。
3. 保存后按[统一导表流程](#oops-通用配表)导出，检查 [PlayerInit.json](../backend/src/config/tables/PlayerInit.json) 并按[服务端发布说明](../backend/README.md#新玩家初始资源)更新服务。首次接入或新增物品编号时先导入物品目录。只调整赠送清单无需执行 SQL，已有玩家的库存不变。

在 Creator 预览中用新游客登录，核对顶部和背包中的初始资源。「月下星愿」单抽后，星钻应从 1,600 降至 1,440。保持本地内存服务运行，退出后用同一游客凭证重新登录，检查余额与已获得的皮肤。详见[祈愿结算与订单恢复](docs/皮肤祈愿与图鉴.md#祈愿结算与订单恢复)。

### 人物图鉴与祈愿配表

在 [奖池表](../config/tables/WishPool.xlsx) 设置扣费、开放时间和保底门槛，在 [奖品表](../config/tables/WishReward.xlsx) 调整入池范围和权重，在 [皮肤表](../config/tables/WishSkin.xlsx) 修改星级。默认「月下星愿」最多 10 抽获得 1 套 4 星及以上皮肤。详见[奖池配置](docs/皮肤祈愿与图鉴.md#奖池配置)。

启动时通过 Oops `JsonUtil.load` 预载五张表，打开祈愿或图鉴时由 [WishRoster](assets/script/game/wish/WishRoster.ts) 组装角色和皮肤。[WishCatalog.json](assets/bundle/game/portraits/WishCatalog.json) 只保存资源路径与 UUID 的对应关系。立绘共用图鉴的 `Actor` 节点，普通循环场景共用 [PortraitScene.prefab](assets/bundle/game/portraits/PortraitScene.prefab)。[导表](#oops-通用配表)后等待 Creator 刷新资源，重新预览即可查看。详见[皮肤祈愿与图鉴](docs/皮肤祈愿与图鉴.md)。

### 平台适配层

游戏层通过平台接口和网络模块访问宿主能力。平台适配器负责调用 `wx`、`tt` 或 `fetch`。

```text
IPlatform
├─ auth   : IAuthProvider   登录凭证、昵称、登录按钮文案/配色
├─ http   : IHttpClient     游戏 HTTP 传输
├─ device : IDeviceService  震动等设备能力
└─ update : IPackageUpdater 小游戏整包更新
```

- **Strategy**：`WechatPlatform` / `DouyinPlatform` / `WebPlatform` 各自实现 `IPlatform`。
- **Factory + Registry**：`PlatformFactory` 按 `tt → wx → Web` 探测并创建适配器；
  新增平台只需实现 `IPlatform` 并注册，不改登录/网络/UI 代码。

平台登录时，`platform.auth.login()` 返回 `{ endpoint, payload }`。游客首次登录提交 `{}`，后续提交本机保存的 `guest_key`。
`AuthService` 统一调用 game-api 并保存 `PlayerSession`。`LoginPresenter` 处理登录结果，`LoginView` 同步显示横竖屏的按钮状态和提示文字。

### 统一网络入口

`Main` 选服后创建一个 [NetworkManager](assets/script/network/NetworkManager.ts)，注入登录、祈愿与热更。页面重开时复用该实例。新增业务接口时，在对应服务中调用 `net.get<T>(path, options)` 或 `net.post<T>(path, body, options)`。

| 用途 | 调用方式 | 行为 |
|---|---|---|
| 公开接口 | `net.get('/v1/wish/pools')` | 只接受网关相对路径，成功返回响应中的 `data` |
| 登录和绑定 | `net.post(endpoint, payload, options)` | 以 JSON 提交。绑定时通过 `options.token` 传入当前游客令牌 |
| 库存和祈愿 | `net.post('/v1/wish/draw', request, { token })` | 令牌仅对本次请求有效。网络层不重发订单，结果不明时由 `AccountWish` 用原请求编号查单 |
| [热更](docs/热更新设计.md) | `net.loadRemoteJson(url, timeoutMs)` | 通过 `oops.res.loadRemote` 读取原始 JSON，无游戏鉴权头 |
| 推送 | `net.channels` | [OopsChannels](assets/script/network/OopsChannels.ts) 封装 Oops 的 `NetManager` 和 `NetNode`。当前服务使用 HTTP，启动时不建立长连接。登录、绑定成功、退出和销毁时清理旧通道 |

游戏请求失败抛出 `NetworkError`，保留真实 HTTP 状态码和业务错误码。登录和祈愿各自校验业务数据并生成界面提示。统一入口处理超时，网络日志省略令牌、请求体、响应体、查询参数和 CDN 地址。

## 本地构建

完整流程（含热更发布、小游戏上传、检查清单）见 [打包流程](./docs/打包流程.md)。

```bash
# Web 测试包，通过当前站点的 /game-api 访问游戏服务
"D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "E:\workspace\TrendyToys\client" \
  --build "platform=web-mobile;debug=true"

# 微信小游戏测试包
"D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "E:\workspace\TrendyToys\client" \
  --build "platform=wechatgame;debug=true"

# 微信小游戏正式包，需先配置正式网关
"D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "E:\workspace\TrendyToys\client" \
  --build "platform=wechatgame;debug=false"

# 抖音小游戏测试包，正式构建请复制配置并设置 debug=false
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
  `resources/config.json` 的 `config.prod.httpServer` 域名加入 request 合法域名（开发者工具可临时关闭域名校验）。

详见 [微信登录接入](./docs/微信登录接入.md)。

## Oops 热更配置生成

在 Creator 构建面板中展开 `oops-plugin-hot-update`。[单独构建 game 包](build-config/hotupdate-bundle.json)已开启「是否生成数据」。其他构建默认关闭，开启前请按[热更新设计](docs/热更新设计.md#62-oops-热更配置生成)核对资源服务器和版本号。

已有构建产物时，在仓库根目录运行 `npm --prefix client run hot:manifest`，即可生成 `client/build/hotupdate-bundle.hotupdate/version.json`。默认地址指向本机热更资源服务。该命令不会构建、发布、覆盖客户端环境配置或修改 CDN。

## 热更本地测试（零成本）

先按[Web 热更构建](docs/Web热更构建.md)生成 `debug=true` 的 Web 测试包。在 `client` 目录运行以下命令。本机提供静态资源，`dev-cdn.js` 将登录和游戏请求转发给本机开发服 `127.0.0.1:9000`。要连接云端测试服，请使用上面的 `start-test.cmd`。

```bash
node tools/prepare-web-hot-update.js --build build/web-mobile --server http://127.0.0.1:8080/
node tools/publish-bundle.js --build build/web-mobile
node tools/dev-cdn.js
# 浏览器打开 http://127.0.0.1:8080/
```

这里的 `prepare` 自动把测试包的版本地址设为 `http://127.0.0.1:8080/trendytoys/version.json`。`publish-bundle.js` 读取构建版本并生成 `cdn/hotupdate/version.json`。`dev-cdn.js` 默认读取 `cdn/hotupdate`，同时监听 8080 和 8123。每次全量构建后重新执行 `prepare` 和发布脚本。仅更新资源时可单独构建并发布 `game` 包。

完整说明和免费 CDN 过渡方案见 [本地热更测试](./docs/本地热更测试.md)，
线上部署方案见 [热更新设计](./docs/热更新设计.md)。

## 已验收

- Web 端：Root/config 加载 → 游客登录 → 登录页交互正常，控制台无脚本错误
- 微信真实登录曾在旧测试环境联调通过。更换测试环境后需重新验证 `wx.login → game-api → game_token` 和玩家创建。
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
