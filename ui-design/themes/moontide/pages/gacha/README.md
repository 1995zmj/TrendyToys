# 月潮星愿 · 皮肤祈愿

[打开祈愿预览](index.html) · [人物图鉴](../book/index.html) · [大厅](../home/index.html)

网页按配表顺序展示首个开放的奖池。点头像切换皮肤，左右滑动可以翻页，预览不改变抽取概率。所有奖池关闭时，单抽和十连停用，仍可查看人物图鉴。立绘由客户端的 Spine 组件实时渲染。已有 Web 客户端截图时，可查看[横屏截图](../../../../dist/moontide/pages/gacha/preview/landscape.png)和[竖屏截图](../../../../dist/moontide/pages/gacha/preview/portrait.png)。

点「概率说明」可查看各星级和每套皮肤的基础概率、保底概率和连续未中次数。「月下星愿」默认每 10 抽至少获得一套 ★★★★ 或 ★★★★★ 皮肤。连续 9 次未中时，第 10 抽只在这两个星级中按权重选择。提前获得其中任一星级会立即重新计数，十连逐次判断。网页只模拟消耗和结果，刷新后清空进度。

## 设置奖池

- [WishPool.xlsx](../../../../../config/tables/WishPool.xlsx) 的 `enabled` 控制开关，`startAt` 和 `endAt` 按北京时间填写，格式为 `YYYY-MM-DD HH:mm:ss`。开始时刻生效，到结束时刻关闭，留空的一端不限时间。
- `costId` 支持体力、金币、星钻、卡包、玩偶和卡片，分别填写 `energy`、`coin`、`gem`、`packs`、`toys` 和 `cards`。`unitCost` 是单抽消耗。`pityCount` 设置保底次数，填 0 关闭，`pityStars` 设置最低星级。
- [WishSkin.xlsx](../../../../../config/tables/WishSkin.xlsx) 的 `stars` 填 1 至 5。在 [WishReward.xlsx](../../../../../config/tables/WishReward.xlsx) 用奖池编号和完整皮肤编号登记奖品，`weight` 决定该池内的相对权重。同一套皮肤在不同奖池里可以使用不同权重。

按[图鉴说明](../book/README.md#更新图鉴数据)统一导表。网页从生成的[预览数据](../../shared/wish/roster.js)读取配置，刷新页面即可核对。

[清单](manifest.json) 引用 [星海列车共用的 4 张图](../../shared/wish/)和 [星钻、眼睛](../../shared/icons/)。[美术记录](../../shared/wish/PROMPTS.md) 保留原画和扁平控件的生成说明。

设计尺寸为横屏 1280 × 720 和竖屏 750 × 1334。调整[布局](../../shared/wish/layout.js)后，在 `ui-design` 运行 `npm run review:wish`，核对两页待审稿，再运行 `npm run accept:wish`。用 `npm run slices` 生成离线切图，`npm run test:slices` 检查切图，用 `npm run export:wish` 重建客户端的 `game/ui/shared/wish/WishStage.prefab`。

## 客户端试玩

[播放 Web 客户端演示](../../../../dist/moontide/pages/gacha/preview/spine-wish.mp4) · [查看十连结果](../../../../dist/moontide/pages/gacha/preview/results-landscape.png)

从大厅进入祈愿，点击立绘可播放互动动作。游客按奖池配置消耗试玩资源。「月下星愿」默认每抽消耗 160 星钻，十抽消耗 1,600 星钻。重复获得的皮肤会累加数量。十连结果按角色和皮肤编号合并，可逐项翻看。点「查看图鉴」定位到当前皮肤并查看持有数量。

[玩法模型](../../../../../client/assets/script/game/WishState.ts)可在 `client` 下用 `npm run test:wish` 验证。运行 [Cocos 导出脚本](../../../../../client/tools/rebuild-moontide-wish.js) 后，两个方向和两页的图层会合并到同一预制体。录像和截图只保存在本地交付目录。
