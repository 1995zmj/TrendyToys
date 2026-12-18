# 月潮星愿 · 人物图鉴

[打开人物图鉴预览](index.html) · [祈愿](../gacha/index.html) · [大厅](../home/index.html)

图鉴按人物分组，上排选角色，下排选皮肤。角色编号和皮肤编号分开显示。顶部进度统计已拥有的可抽皮肤种数，同款重复获得会增加持有数量。网页只演示头像、配色和切换，完整 Spine 动画在游戏内查看。已有 Web 客户端截图时，可查看[横屏截图](../../../../dist/moontide/pages/book/preview/landscape.png)和[竖屏截图](../../../../dist/moontide/pages/book/preview/portrait.png)。

[清单](manifest.json) 引用 [星海列车共用的 4 张图](../../shared/wish/)和 [星钻、眼睛](../../shared/icons/)。[美术记录](../../shared/wish/PROMPTS.md) 保留原画和扁平控件的生成说明。

设计尺寸为横屏 1280 × 720 和竖屏 750 × 1334。调整[布局](../../shared/wish/layout.js)后，在 `ui-design` 运行 `npm run review:wish`，核对两页待审稿，再运行 `npm run accept:wish`。用 `npm run slices` 生成离线切图，`npm run test:slices` 检查切图，用 `npm run export:wish` 重建客户端的 `game/ui/shared/wish/WishStage.prefab`。

## 人物与皮肤

网页读取 [Char](../../../../../client/assets/bundle/Char/) 目录中的头像。客户端在横屏右侧或竖屏下方展示人物档案。每页最多 4 个角色或 5 套皮肤，数量不足时居中。点击头像切换，滑动翻页。图鉴保留每个人物最近一次选择，支持左右箭头逐套浏览。

## 动态立绘

[全身横屏](../../../../dist/moontide/pages/book/preview/full-landscape.png) · [全身竖屏](../../../../dist/moontide/pages/book/preview/full-portrait.png)

[客户端控制器](../../../../../client/assets/script/game/view/WishStage.ts)通过[图鉴目录](../../../../../client/assets/bundle/game/portraits/WishCatalog.json)按需加载 [Spine 立绘](../../../../../client/assets/bundle/Char/)，所有皮肤共用一个 `Actor` 节点。在图鉴中点立绘或「互动」播放 `motion`，结束后回到 `idle`。点眼睛可查看全身，再点画面还原。点「场景」按需播放过场。普通循环场景共用一个模板，「破浪远航」使用独立时间轴。在[图鉴表](../../../../../config/tables/Wish.xlsx)中维护角色、皮肤、动作名和显示范围，保存后运行[导出图鉴](../../../../../config/导出图鉴.bat)。新增资源及权重的设置见[客户端说明](../../../../../client/docs/皮肤祈愿与图鉴.md)。
