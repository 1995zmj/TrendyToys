# 月潮星愿 · 皮肤祈愿

[打开祈愿预览](index.html) · [人物图鉴](../book/index.html) · [大厅](../home/index.html)

「月下星愿」只抽角色皮肤。点头像切换预览，名称、边框和十连按钮使用对应的主题色。左右滑动可以切换或翻页，预览不改变概率。概率和模拟结果来自[角色配置](../../../../../config/wish-characters.json)，静态预览不扣星钻、不保存结果。立绘由客户端的 Spine 组件实时渲染。已有 Web 客户端截图时，可查看[横屏截图](../../../../dist/moontide/pages/gacha/preview/landscape.png)和[竖屏截图](../../../../dist/moontide/pages/gacha/preview/portrait.png)。

[清单](manifest.json) 引用 [星海列车共用的 4 张图](../../shared/wish/)和 [星钻、眼睛](../../shared/icons/)。[美术记录](../../shared/wish/PROMPTS.md) 保留原画和扁平控件的生成说明。

设计尺寸为横屏 1280 × 720 和竖屏 750 × 1334。调整[布局](../../shared/wish/layout.js)后，在 `ui-design` 运行 `npm run review:wish`，核对两页待审稿，再运行 `npm run accept:wish`。用 `npm run slices` 生成离线切图，`npm run test:slices` 检查切图，用 `npm run export:wish` 重建客户端的 `game/ui/shared/wish/WishStage.prefab`。

## 客户端试玩

[播放 Web 客户端演示](../../../../dist/moontide/pages/gacha/preview/spine-wish.mp4) · [查看十连结果](../../../../dist/moontide/pages/gacha/preview/results-landscape.png)

从大厅进入祈愿，点击立绘可播放互动动作。游客使用大厅的试玩星钻，每抽消耗 160，十抽消耗 1,600。重复获得的皮肤会累加数量。十连结果按角色和皮肤编号合并，可逐项翻看。点「查看图鉴」定位到当前皮肤并查看持有数量。

[玩法模型](../../../../../client/assets/script/game/WishState.ts)可在 `client` 下用 `npm run test:wish` 验证。运行 [Cocos 导出脚本](../../../../../client/tools/rebuild-moontide-wish.js) 后，两个方向和两页的图层会合并到同一预制体。录像和截图只保存在本地交付目录。
