# client/tools

在 `client` 目录执行 `npm run init` 初始化开发环境。[init.js](init.js) 从 [plugins.json](plugins.json) 读取 Oops 插件版本，并应用 [patches](patches/) 中的补丁。升级和修复步骤见[客户端说明](../README.md#初始化开发环境)。

## 配表

在仓库根目录运行 `npm --prefix client run table:sync`，或双击[导出配表.bat](../../config/导出配表.bat)。Creator 的「Oops Framework → 框架工具 → Excel转Json与Ts」调用相同的导表脚本。命令行和 Creator 都需要能找到 Node.js 24。

[配表目录](../../config/tables/)包含 `WishRole.xlsx`、`WishSkin.xlsx`、`WishScene.xlsx`、`WishPool.xlsx`、`WishReward.xlsx`、`Resource.xlsx`、`PlayerInit.xlsx` 和 `PointsExchange.xlsx`。每份使用第一张工作表，保留前五行 Oops 表头，从第 6 行开始编辑。[导表入口](run-excel-to-json.js)调用 Oops 插件，校验数据和资源，并同步以下产物。

| 范围 | 产物 |
| --- | --- |
| 客户端 | [图鉴、奖池、奖品和兑换清单表](../assets/bundle/game/config/game/)、[TypeScript 表类](../assets/script/config/)、[资源目录与构建索引](../assets/bundle/game/portraits/)及祈愿预制体 |
| 离线工具 | [网页预览数据](../../ui-design/themes/moontide/shared/wish/roster.js)，由 [WishRoster](../assets/script/game/wish/WishRoster.ts) 组装的图鉴生成 |
| 服务端 | [表目录](../../backend/src/config/tables/)中的 `Resource.json`、`PlayerInit.json`、`WishPool.json`、`WishReward.json` 和 `WishSkin.json` |
| PostgreSQL | [物品目录 SQL](../../backend/database/seeds/003_player_resources.sql)，由 `Resource.xlsx` 中的普通资源和 `WishSkin.xlsx` 中的皮肤共同生成 |

客户端的 `table:wish`、`table:player-init` 和 `ui:wish` 均执行全量导出。`ui:wish` 还会检查预制体，`table:wish` 会继续运行祈愿测试。服务端 JSON 与 Excel 工作簿同名，统一写入 `backend/src/config/tables/`。在仓库根目录运行 `npm --prefix backend run table:wish` 可校验祈愿消耗和奖品编号。修改 `PlayerInit.xlsx` 只影响新玩家赠送清单，物品目录保持不变。

首次引入奖池和奖品表时，按[打包流程](../docs/打包流程.md)配套发布主包和 `game` 包，并设置最低客户端版本。新增物品编号时还需在目标 PostgreSQL 数据库执行物品目录 SQL，详见[服务端说明](../../backend/README.md#新玩家初始资源)。导表只生成文件。执行时使用连接配置的 `search_path`，通过 `ON CONFLICT (item_id) DO NOTHING` 保留已有商品设置。新增条目默认关闭兑换，玩家库存保持不变。

## 构建 / 发布

| 文件 | 用途 |
|---|---|
| `build-hotupdate.bat` | 只构建 `game` bundle，不改 CDN |
| `build-hotupdate.js` | `--run` 调用 Creator 构建资源包，`--manifest` 通过已安装的 Oops 插件为现有资源包生成清单 |
| [oops-hot-update.cjs](oops-hot-update.cjs) | Oops 构建插件的[平台适配](../docs/热更新设计.md#62-oops-热更配置生成)，按目标生成 Bundle 清单或原生 manifest |
| `publish-hotupdate.bat` | 只把已构建的 bundle 发布到 `cdn/hotupdate` |
| `publish-bundle.js` | 发布已构建的 bundle，`--from-build` 可校验并使用插件生成的配置 |

标准两步：

```text
client\tools\build-hotupdate.bat
client\tools\publish-hotupdate.bat
```

发布完整构建：

```text
client\tools\publish-hotupdate.bat --build build/web-mobile
```

## 完整构建与热更地址

| 文件 | 用途 |
|---|---|
| [prepare-web-hot-update.js](prepare-web-hot-update.js) | 整理远程资源，读取 `settings.engine.debug`，更新测试包或正式包对应的版本文件地址 |

Creator [自动选服](../README.md#自动选择游戏服务器)。`debug=true` 用测试服，`debug=false` 用正式服。单独构建 `game` 资源包不切换环境。Web 全量构建后、发布资源前，在 `client` 目录运行以下命令，以测试包配合本机 CDN 验证热更。

```sh
node tools/prepare-web-hot-update.js --build build/web-mobile --server http://127.0.0.1:8080/
```

回环地址自动使用同源的 `/trendytoys/version.json`。其他 CDN 可用 `--version-url` 指定绝对地址。正式包使用 HTTPS CDN。默认保留游戏服务器地址。仅调试包可显式传入 `--test-api https://<测试网关>/game-api`，用构建时的网关校验规则替换产物中的 `config.test.httpServer`。

私有测试服请使用新的 Web 调试构建，直接执行 `node tools/prepare-web-hot-update.js --build build/web-mobile --stage-test build/test-site`。该模式输出独立目录并保留原构建，生成同源的主包、热更资源和清单，详见 [Web 测试部署](../docs/Web测试部署.md)。

## 本地服务

| 文件 | 用途 |
|---|---|
| `dev-cdn.js` | 同时提供主包 + CDN 的本地服务（根目录 `cdn/server.js` 只提供 CDN） |

## 预制体

| 文件 | 用途 |
|---|---|
| [导出到Cocos.bat](../../ui-design/导出到Cocos.bat) | 导出月潮星愿热更新、登录和大厅预制体 |
| `rebuild-moontide-hotupdate.js`、`import-moontide-hotupdate.js` | `npm run ui:hotupdate` 生成首包预制体，压缩横竖屏背景，首包图片的 UUID 独立于 game 包 |
| `import-moontide-images.js` | 同步定稿切图、共享图和九宫格边距，沿用已有 UUID |
| `ui-meta.js` | 生成 Cocos 图片、目录的元数据和预制体节点标识 |
| `rebuild-moontide-login.js`、`rebuild-moontide-home.js` | 分别重建登录和大厅预制体 |
| `rebuild-moontide-dialog.js` | `npm run ui:dialog` 从主题同步六张共享图，重建带 CommonDialog、GameButton 和输入拦截的独立预制体 |
| [rebuild-moontide-wish.js](rebuild-moontide-wish.js) | 复用导表时已校验的图鉴和资源，重建祈愿、星门和场景预制体，刷新资源 UUID 与构建依赖索引 |
| `prefab-builder.js` | 极简 prefab 构造工具 |
| [adaptive-layout.js](adaptive-layout.js) | 以竖屏稿为基础合并横屏差异，生成一套节点与 `AdaptiveLayout` 组件引用 |
| [ui-bindings.cjs](ui-bindings.cjs) | 从现有 Prefab 或设计稿导出结果生成 Cocos 绑定组件，并写入节点和组件引用 |

首包热更新和游戏包的登录、大厅、祈愿均使用单个 `Layout`。横屏单独替换的背景、遮罩和资源栏底图由组件直接引用。新增共享控件时请保持两套设计中的相对路径和同级绘制顺序一致。横屏专属入口放在可整体显隐的父节点下。手动调整 Prefab 能改变竖屏基准，下一次从设计稿重建时会被覆盖，长期保留的调整请同步到 [UI 设计源](../../ui-design/README.md)。

首次切换到该结构时，请同时发布包含 `AdaptiveLayout` 和绑定类的主包及配套的 `game` 资源包，并在版本清单设置匹配的最低客户端版本。热更新页位于首包，修改后需重建主包。

在 `client` 下运行 `npm run ui:login` 或 `npm run ui:home`，从[定稿资源](../../ui-design/themes/moontide/)同步对应页面。登录页 3 张专属图保存在 `ui/login/moontide/`，大厅 49 张专属图保存在 `ui/home/moontide/`。两页共用 [ui/shared](../assets/bundle/game/ui/shared/) 的 5 张图。大厅导出时还会重建 [CommonDialog](../assets/bundle/game/ui/shared/dialog/CommonDialog.prefab)，该组件的 6 张图位于 `ui/shared/dialog/`。移动客户端图片时请保留相应的 `.meta`。

可单独运行 `node --test tools/ui-prefabs.test.js`，校验热更页、登录页、大厅、公共弹窗和图鉴的节点与图片引用。`npm run ui:sync` 仅生成离线预览，复制时保留整个 `ui-design/dist/moontide/` 目录。

在 `client` 下运行 `npm run test:wish` 可检查祈愿接口、断线查单、库存与保底同步及揭晓动画。安装仓库 `backend` 的依赖且当前有开放奖池时，测试会启动本机临时 HTTP 服务，使用内存库存验证游客抽取后重新登录的余额，以及模拟微信登录下重复请求只扣费一次。

[rebuild-moontide-points.js](rebuild-moontide-points.js) 分别生成「我的积分」和「积分兑换清单」两个独立预制体，均支持横竖屏。先在仓库根目录运行 `npm --prefix ui-design ci` 安装导出依赖，然后运行 `npm --prefix client run ui:points`。[moontide-points-art.js](moontide-points-art.js) 导出余额卡、奖品卡和装饰，并将[资源插图](exchange-resource-art.js)及[雪绒兔系列插图](exchange-bunny-art.js)输出到 `game/ui/exchange`。卡片和展开详情共用同一张奖品图。仅修改[积分兑换清单](../README.md#积分兑换清单)数据时，运行 `table:sync` 即可。

### 节点绑定

导出设计稿时，`savePrefab` 会生成 [TypeScript 组件](../assets/script/game/bindings/)、对应的 `.meta` 和根节点上的 `@property` 引用。热更新、登录、大厅、积分和兑换清单各挂一个绑定组件，`WishStage` 同时挂载 `WishBinding`、`WishBookBinding` 和 `WishResultBinding`。热更新的两张背景和全部控件贴图均使用首包 UUID。

手动编辑时先在 Creator 保存并关闭预制体，在 `client` 运行以下命令。保存本身不会触发生成。

| 操作 | 命令 |
|---|---|
| 只读检查代码和引用是否同步 | `npm run ui:bindings:check` |
| 同步热更新、登录、大厅、积分、兑换清单和祈愿的绑定 | `npm run ui:bindings` |
| 只同步首包热更新 | `npm run ui:bindings -- hotupdate` |
| 只同步指定页面，可传多个页面名 | `npm run ui:bindings -- login home` 或 `npm run ui:bindings -- wish` |

同步时优先用原始节点的 `fileId` 定位，改名或移动后仍指向同一对象。删除后重新创建的节点按原路径恢复，同时更新 `AdaptiveLayout.targets` 中的横屏引用。找不到唯一的目标、组件类型不符或脚本 UUID 异常时，命令会报错。所有选中页面通过校验后才开始写入。单独同步保留预制体的手动排版，下一次从设计稿完整导出仍会重建页面。

新增控件时，在[热更新清单](bindings/hotupdate.cjs)、[登录和大厅清单](bindings/pages.cjs)或[祈愿清单](bindings/wish.cjs)中声明字段。例如 `guestButton: 'Layout/HUD/guest'` 直接引用节点，`guestText: 'Label:Layout/HUD/guest/Text'` 引用标签，同类型的多个控件可以写成数组。大厅的按钮数组还生成一份固定的 `buttonIds`，点击时用原始功能编号分发。装饰图层无需登记。修改清单后运行同步命令，随预制体一起提交清单、生成脚本和 `.meta`。

## 构建配置

构建配置在 `client/build-config/`：

- `web-mobile.json` — 完整 Web 构建
- `hotupdate-bundle.json` — 只构建 `game` bundle
- `bytedance-mini-game.json` — 抖音小游戏
