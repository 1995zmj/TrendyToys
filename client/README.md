# TrendyToys Client

Cocos Creator 3.8.8 + TypeScript + [Oops Framework](https://github.com/dgflash/oops-plugin-framework) 竖屏小游戏客户端。

在仓库根目录运行 `npm --prefix client test` 执行全部客户端回归测试。需要 Node.js 24 和 `client` 的开发依赖，测试使用本地数据和模拟的引擎、网络边界。

## 自定义 Timeline 运行时

客户端使用 [timeline-runtime](extensions/timeline-runtime/README.md) 作为项目扩展，公开入口为 `db://timeline-runtime/index`。其他 Cocos 工程可以直接复制整个插件目录到自己的 `extensions/` 下，或解压发行包。示例和安装步骤见插件说明。

在仓库根目录运行 `npm --prefix client run test:timeline` 测试插件，运行 `npm --prefix client run pack:timeline` 生成 `dist/timeline-runtime/` 下的版本化 ZIP。测试使用 Node.js 24，打包使用支持 ZIP 的 bsdtar，Windows 下调用 `tar.exe`。[时间轴编辑器](../timeline-editor/README.md) 单独运行。

## 场景与正式页面

Creator 顶部选择 **Current scene**，打开 [main.scene](assets/scenes/main.scene) 预览正式流程。Web 端点击“游客试玩”即可进入大厅。头像和齿轮都可以打开账号面板，退出后回到登录页。

| 页面 | 预制体 | 控制脚本 |
| --- | --- | --- |
| 月潮星愿热更新 | [resources/ui/hotupdate](assets/resources/ui/hotupdate/hotupdate.prefab) | [HotUpdateView](assets/script/hotupdate/view/HotUpdateView.ts) |
| 月潮星愿登录页 | [game/ui/login](assets/bundle/game/ui/login/login.prefab) | [LoginView](assets/script/game/view/LoginView.ts) |
| 月潮星愿大厅 | [game/ui/home](assets/bundle/game/ui/home/home.prefab) | [HomeView](assets/script/game/view/HomeView.ts) |
| 公共弹窗 | [game/ui/shared/dialog](assets/bundle/game/ui/shared/dialog/CommonDialog.prefab) | [CommonDialog](assets/script/game/ui/CommonDialog.ts) |

启动时先打开首包里的月潮星愿热更页，登录页加载并绑定完成后才关闭。Creator 预览、关闭热更或未配置 `versionUrl` 时，跳过版本检查，直接加载构建指定的 `game` 包。若构建使用远程分包，仍可能需要联网。

检查版本和加载默认包时只显示状态与移动的星光。发现新版本后点击「立即更新」，下载进度按界面和音效的资源项加权计算。资源或登录页加载失败可点「重新加载」，客户端版本过低时点「重新检查」。详见[热更新设计](docs/热更新设计.md)。

发布时需同步构建主包与 game 包，并按[打包流程](docs/打包流程.md)设置匹配的最低客户端版本。新客户端要求 game 包同时提供登录、大厅、公共弹窗、祈愿图鉴和通用场景预制体。[ui/shared](assets/bundle/game/ui/shared/) 包含登录和大厅共用的 5 张图，以及 `dialog/` 下的 6 张公共弹窗图。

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

以下是 Cocos Creator 3.8.8 Web Mobile 独立测试构建的浏览器截图，使用本地 game 包与游客登录。

[竖屏登录](docs/月潮星愿/login-portrait.png) · [横屏登录](docs/月潮星愿/login-landscape.png) · [长屏登录](docs/月潮星愿/login-tall.png) · [微信入口模拟](docs/月潮星愿/login-wx.png) · [抖音入口模拟](docs/月潮星愿/login-tt-wide.png)

[竖屏大厅](docs/月潮星愿/cocos-portrait.png) · [横屏大厅](docs/月潮星愿/cocos-landscape.png) · [长屏大厅](docs/月潮星愿/cocos-tall.png) · [工坊弹窗](docs/月潮星愿/cocos-workshop.png)

- [UI 资源库](../ui-design/index.html) 按主题和页面收纳[设计源与定稿切图](../ui-design/README.md)。导入工具直接读取 `ui-design/themes/moontide/`。三页一起更新时，在 `ui-design` 运行 `npm run export:cocos`。
- [热更新预览](../ui-design/themes/moontide/pages/hotupdate/index.html) 可切换检查、确认、下载、失败和版本提示。单独同步热更新时，在 `client` 运行 `npm run ui:hotupdate`。首次使用请在 `ui-design` 下用 Node.js 20.9 以上执行 `npm ci`。11 张启动贴图全部放在 [首包目录](assets/resources/ui/hotupdate/moontide/)，修改后需重建主包。
- 单页更新时，在 `client` 运行 `npm run ui:login` 同步[登录页](../ui-design/themes/moontide/pages/login/README.md)的 [3 张专属图](assets/bundle/game/ui/login/moontide/)，或运行 `npm run ui:home` 同步[主界面](../ui-design/themes/moontide/pages/home/README.md)的 [49 张专属图](assets/bundle/game/ui/home/moontide/)及公共弹窗。单独更新弹窗用 `npm run ui:dialog`。
- 运行前保存并关闭正在编辑的预制体。有改动时，生成器把旧预制体备份到 `ui-design/dist/backups/`，手工改动不会自动合并。
- 大厅根节点下的 `portrait`、`landscape` 分别是竖屏和横屏，默认显示竖屏。各方向的 `HUD` 下按按钮分组，可逐层编辑图标、文字和角标。大厅的 `MoreMenu` 保存六宫格入口，运行时由弹窗内容区展示。
- 在 `client` 运行 `npm run ui:sync` 仅生成离线预览，不修改客户端。打开 `ui-design/dist/moontide/pages/<id>/index.html` 浏览切图，打开同级 `rebuild.html` 查看组装。复制时保留整个 `moontide/` 目录及其中的 `shared/`。
- [card-effects.scene](assets/scenes/card-effects.scene) 用于[卡牌特效测试](docs/卡牌CSS特效测试场景.md)，不加入正式构建。

## 登录

- `Main.run()` 在 Root 加载配置后注入平台登录、GameApi 和 SafeStorage。网关和超时使用 [resources/config.json](assets/resources/config.json) 当前环境的 `httpServer` 和 `httpTimeout`（毫秒）。
- 只有确认本机没有凭证才自动建号。读取异常时重试原账号。凭证损坏或服务端返回 `GUEST_CREDENTIAL_INVALID` 时，玩家可取消或确认新建。新账号登录响应校验通过后才替换原凭证。

- 资源就绪后，登录页按平台显示对应入口。
  - **微信一键登录**（微信小游戏）：`wx.login` → `POST /v1/auth/wechat` → `game_token`。
  - **抖音一键登录**（抖音小游戏）：`tt.login` → `POST /v1/auth/douyin` → `game_token`。
  - **游客试玩**。请求 `/v1/auth/guest`，由服务端创建玩家并返回 `game_token`。本机保存游客凭证，后续登录复用同一账号。发布包需要登录成功才能进入大厅。
  - **Creator 网页预览**。如果开发服缺少游客接口或网络连接失败，可以选「本地试玩」或「重试登录」。本地试玩只使用临时道具，不创建或绑定账号，不读写正式库存，退出时保留原登录凭证。账号被限制、已绑定、凭证失效和存储异常仍按原来的规则处理。
- 只在首次登录时命名：拿到平台昵称用昵称，拿不到按平台生成「微信玩家xxxx」/「抖音玩家xxxx」；
  之后登录不再改名。
- 登录态（`game_token`）保存在本机。未绑定时退出登录保留游客凭证，清除本机存储后再次试玩会创建新账号。旧版离线 guest id 不作为服务端登录凭证。
- **绑定游客账号**。先使用游客试玩，在大厅点头像或设置，选择「绑定微信」或「绑定抖音」并确认。微信和抖音小游戏各提供本平台入口，网页版暂不支持绑定。成功后保留玩家 ID、昵称和服务端积分，旧游客凭证失效。换设备后用同一平台账号登录同一小游戏即可找回角色。
- 若平台已有角色，绑定会被拒绝，保留两个账号。直接从登录页一键登录可能创建独立角色，本机有游客凭证时会先提示。试玩道具和图鉴仍会在退出大厅后重置。详见[绑定规则和验收](../backend/README.md#从游客升级为平台账号)。
- 微信登录需要 `WECHAT_APPID` / `WECHAT_SECRET`，抖音登录需要 `DOUYIN_APPID` / `DOUYIN_SECRET`，
  都只放后端环境变量并部署 `game-api`。微信步骤见
  [微信登录接入](./docs/微信登录接入.md)，抖音见 [抖音小游戏打包](./docs/抖音小游戏打包.md)。

## 操作与界面

[TrialSession](assets/script/game/TrialSession.ts) 在每次进入大厅时创建，管理余额、库存、领取记录和按需创建的 WishState。[TrialPresenter](assets/script/game/TrialPresenter.ts) 按操作结果更新提示和导航。返回大厅时释放立绘、头像和场景引用，余额与收藏一直保留到退出大厅。

- 登录成功后进入月潮星愿大厅，昵称来自当前会话。游客可从「进入工坊」试做雪绒兔、交付订单、拆包和查看图鉴，试玩进度在退出大厅后重置。平台账号显示正式余额，旧服务未返回库存时显示「—」。点击眼睛隐藏界面，再点画面恢复。
- 微信 / 抖音小游戏、Web 均可运行。通过 Oops `DeviceUtil.getSafeAreaRect()` 获取安全区，背景和遮罩铺满画布。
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
    card-effects.scene      # 卡片特效验证场景（独立于 Main）
  resources/
    config.json             # Oops 游戏配置 + GUI 层级
    ui/hotupdate/           # 热更启动页和独立图片
    card-effects/           # 特效测试卡面、贴图与 shader
  bundle/game/
    audio/                  # click/drop/clunk/coin/win/fail 短音效
    common/prefab/          # Oops 弹窗遮罩、短提示和淡入淡出动画
    config/game/Cards.json  # 卡牌表（由 Excel 生成）
    ui/login/               # 登录预制体和 moontide/ 下的 3 张专属图
    ui/home/                # 大厅预制体和 moontide/ 下的 49 张专属图
    ui/shared/              # 跨页面控件图、dialog/ 下的公共弹窗及切图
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
      ui/UIAssets.ts        # UIID 与共享资源清单
      ui/UIConfig.ts        # 窗口层级与 View 注册
      LoginPresenter.ts     # 登录方式选择、失败处理、重试和进入大厅
      TrialSession.ts       # 试玩资产、订单、领奖与收藏
      TrialPresenter.ts     # 试玩操作与弹窗导航
      ui/UiKit.ts           # 颜色、文本与卡片特效预览绘制
      ui/BaseView.ts        # Oops GameComponent、尺寸监听和节点绑定
      ui/ViewLayout.ts      # 安全区、横竖屏、背景裁切和原画模式
      ui/Toast.ts           # Oops 短提示与资源可用性检查
      ui/GameButton.ts      # Oops UIButton 和动态按钮绑定
      ui/GameAudio.ts       # 从 game 分包取音效并交给 oops.audio 播放
      view/PlayerViewModel.ts  # 大厅和图鉴共用的 Oops MVVM 展示数据
      view/LoginView.ts     # 登录页布局、按钮和状态展示
      view/HomeView.ts      # 大厅与账号面板
      view/WishStage.ts     # 祈愿与图鉴交互
      view/WishLayout.ts    # 沿用大厅坐标系，适配立绘与结算页
      AuthService.ts        # 登录态、guest id、game_token 本地保存
      GameApi.ts            # game-api 客户端（依赖 IHttpClient）
      GameConfig.ts         # 界面配色
```

### Oops Framework

- 框架版本：`extensions/oops-plugin-framework`（GitHub `master`，v2.1.0，Creator 3.8.x）。
- 首次拉取 / 更新：运行 `update-oops-plugin-framework.bat`（Windows）或 `update-oops-plugin-framework.sh`。
- `Root` 加载 `resources/config.json` 并初始化 `oops.res/audio/storage/message/timer/gui`。随后 `Main.run()` 把打开登录页的回调传给 `HotUpdateManager.run()`，由管理器控制启动页的显示与关闭。
- 正式页面通过 `oops.gui` 打开，配置见 `game/ui/UIConfig.ts`。
- 本地存储走 `oops.storage`（发布包加密）；`SafeStorage` 会把旧版明文 key 自动迁移到新格式。
- 业务窗口放在 `bundle/game/ui/<页面名>/`，在 `UIAssets.ts` 声明资源，`UIConfig.ts` 注册 View。登录和大厅在运行时绑定脚本，公共弹窗在导出时写入脚本。

#### 页面与会话

- 每次打开登录页时，`Main` 为本次登录创建独立的 `CommonDialog.scope()`。`LoginPresenter` 根据登录结果决定重试、提示绑定或确认新建账号，弹窗仍由 Oops 的 PopUp 层显示。`LoginView` 在 Oops 的 `onBeforeRemove` 回调中释放 Presenter，避免迟到的请求重新弹窗或进入大厅。
- `TrialSession` 在操作成功后通知入口，`Main` 通过 `oops.message` 发布 `TrialSession.Changed`。祈愿使用入口注入的 `oops.random` 随机源，扣费和收藏都完成后再通知一次。
- `HomeView` 通过 `GameComponent.on` 接收当前会话的消息，调用 `PlayerViewModel.sync()`。横竖屏和图鉴在首次绑定时读取同一份展示值，后续由 `oops.mvvm` 更新对应的文字和红点。只观察扁平展示字段，钱包、收藏和领取记录保留在业务模型中。
- `GameComponent.load` 管理随大厅销毁的祈愿预制体。关闭大厅时，`PlayerViewModel.dispose()` 解除数据绑定并移除本次会话的标签。子类重写 `onDestroy` 时调用 `super.onDestroy()`，让框架清理消息和资源。需要在切换皮肤时立刻释放的 UUID 资源仍由图鉴按使用时间管理。
- 设计稿导出的普通按钮使用 `bindButton`，由 Oops 处理防连点。登录、绑定等异步操作仍会禁用按钮直至请求结束。图鉴滑动选项保留连续操作。图鉴的短提示使用 `oops.gui.toast`，旧包缺少提示预制体时显示已有的公共弹窗。

### 新玩家初始资源

1. 打开 [PlayerInit.xlsx](../config/tables/PlayerInit.xlsx)，保留前 5 行表头。从第 6 行开始只改黄色 C 列「初始数量」，填非负整数，填 0 跳过。D 列是静态试玩参考，修改它不会改变游戏。
2. 第 6 至 11 行依次为体力、金币、星钻、卡包、玩偶、卡片。第 12 行起可送皮肤，例如将「霜蓝剑阵」的 C12 填 1。要新增皮肤，先在 [Wish.xlsx](../config/tables/Wish.xlsx) 启用并导出图鉴，再复制一行填写完整编号、名称和数量。
3. 保存后双击 [导出新玩家资源.bat](../config/导出新玩家资源.bat)，或在 `client` 目录运行 `npm run table:player-init`。导出会检查编号、数量和皮肤启用状态，生成[服务端配置](../backend/src/config/player-init.json)和[物品目录 SQL](../backend/database/seeds/003_player_resources.sql)。初始资源使用这个独立入口。
4. 按[服务端发布说明](../backend/README.md#新玩家初始资源)更新服务端。首次接入或新增编号时先导入物品目录。只调数量时只需重新导表和更新服务端。

游客在大厅「背包」查看账号库存，点「试玩背包」查看本次试玩道具。试玩期间顶部显示试玩余额。用平台账号进入时，大厅和图鉴显示正式库存。现有制作、开包和祈愿只消耗试玩资源。

### 人物图鉴与祈愿配表

编辑 [Wish.xlsx](../config/tables/Wish.xlsx) 的「角色」「皮肤」「场景」三张表，从第 6 行开始维护数据。保存后双击 [导出图鉴.bat](../config/导出图鉴.bat)，或者在 `client` 中首次执行 `npm install` 后运行 `npm run table:wish`。导表会同步图鉴目录和构建索引。立绘共用图鉴的 `Actor` 节点，普通循环场景共用 [PortraitScene.prefab](assets/bundle/game/portraits/PortraitScene.prefab)，新增普通皮肤无需单独建预制体。重新预览 Creator 即可查看。详见[皮肤祈愿与图鉴](docs/皮肤祈愿与图鉴.md)。

### 卡牌配置表（Excel → JSON，工具链保留）

- 旧卡牌表位于仓库根 `config/tables/Cards.xlsx`，`编号【KEY】` 列是主键。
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
`AuthService` 统一调用 game-api → 保存 `PlayerSession`。平台适配器提供入口文案和登录凭证，`LoginPresenter` 处理登录结果，`LoginView` 同步显示横竖屏的按钮状态和提示文字。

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
  `resources/config.json` 当前环境的 `httpServer` 域名加入 request 合法域名（开发者工具可临时关闭域名校验）。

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
