# 月潮星愿 · 人物图鉴

[打开人物图鉴预览](index.html) · [祈愿](../gacha/index.html) · [大厅](../home/index.html)

图鉴按人物分组，上排选角色，下排选皮肤。星星表示星级，试玩收集目标按启用奖池中的皮肤去重，保留已经获得的收藏。未入池且未拥有的皮肤只供展示。重复获得同款只增加持有数量。网页不读取玩家库存，当前所有开放奖池都未包含的皮肤标为「仅展示」。完整 Spine 动画在游戏内查看。已有 Web 客户端截图时，可查看[横屏截图](../../../../dist/moontide/pages/book/preview/landscape.png)和[竖屏截图](../../../../dist/moontide/pages/book/preview/portrait.png)。

[清单](manifest.json) 引用 [星海列车共用的 4 张图](../../shared/wish/)和 [星钻、眼睛](../../shared/icons/)。[美术记录](../../shared/wish/PROMPTS.md) 保留原画和扁平控件的生成说明。

设计尺寸为横屏 1280 × 720 和竖屏 750 × 1334。调整[布局](../../shared/wish/layout.js)后，在 `ui-design` 运行 `npm run review:wish`，核对两页待审稿，再运行 `npm run accept:wish`。用 `npm run slices` 生成离线切图，`npm run test:slices` 检查切图，用 `npm run export:wish` 重建客户端的 `game/ui/shared/wish/WishStage.prefab`。

## 人物与皮肤

网页读取 [Char](../../../../../client/assets/bundle/Char/) 目录中的头像。客户端在横屏右侧或竖屏下方展示人物档案。每页最多 4 个角色或 5 套皮肤，数量不足时居中。点击头像切换，滑动翻页。图鉴保留每个人物最近一次选择，支持左右箭头逐套浏览。

## 动态立绘

[全身横屏](../../../../dist/moontide/pages/book/preview/full-landscape.png) · [全身竖屏](../../../../dist/moontide/pages/book/preview/full-portrait.png)

[客户端控制器](../../../../../client/assets/script/game/view/WishStage.ts)从三张 Oops 配表组装图鉴，通过[资源目录](../../../../../client/assets/bundle/game/portraits/WishCatalog.json)按需加载 [Spine 立绘](../../../../../client/assets/bundle/Char/)。所有皮肤共用一个 `Actor` 节点。点立绘或「互动」播放 `motion`，结束后回到 `idle`。点眼睛可查看全身，再点画面还原。点「场景」按需播放过场。普通循环场景共用一个模板，「破浪远航」和「白蔷誓约」使用独立时间轴。

## 更新图鉴数据

在 [WishRole.xlsx](../../../../../config/tables/WishRole.xlsx) 维护人物档案，在 [WishSkin.xlsx](../../../../../config/tables/WishSkin.xlsx) 维护皮肤、星级、动作名和显示范围，在 [WishScene.xlsx](../../../../../config/tables/WishScene.xlsx) 设置过场。新增可抽皮肤时，按[奖池说明](../gacha/README.md#设置奖池)配置 `WishPool` 和 `WishReward`。只有建号时也要赠送该皮肤，才需要填写 [PlayerInit.xlsx](../../../../../config/tables/PlayerInit.xlsx)。各工作簿保留前五行 Oops 表头，从第 6 行开始编辑。

先用 Node.js 24 [初始化客户端](../../../../../client/README.md#初始化开发环境)。保存后双击[导出配表.bat](../../../../../config/导出配表.bat)，或在仓库根目录运行 `npm --prefix client run table:sync`。这会同时更新[网页图鉴数据](../../shared/wish/roster.js)、客户端配表、预制体索引和服务端配置。在 `ui-design` 下运行 `npm run export:wish` 也会触发全量导出。新增素材、权重和发布要求见[客户端说明](../../../../../client/docs/皮肤祈愿与图鉴.md)。

本地文件和预览服务器共用 `roster.js`。只需根据已导出的 Oops 配表刷新网页时，在 `ui-design` 下运行 `npm run catalog`，然后重新加载页面。
