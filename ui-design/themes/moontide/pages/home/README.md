# 月潮星愿 · 主界面

[预览大厅](index.html) · [从登录页开始](../login/index.html) · [资源库](../../../../index.html) · [定稿清单](manifest.json)

浏览器根据窗口方向切换[横屏](art/landscape.png)和[竖屏](art/portrait.png)原画。点击眼睛隐藏界面，再点画面或按 Esc 恢复。

## 预览交互

- 选择「进入工坊」→「制作一件」→「订单」→「交付订单」→「开包」→「拆开卡包」，查看雪绒兔的制作和收藏流程。
- 底部的[祈愿](../gacha/index.html)和[图鉴](../book/index.html)打开星海列车设计预览。各页示例数据独立。
- 点击活动图下的圆点可切换三张预告。竖屏收起的入口可在右上角菜单找到。
- 角色、活动和资源数值均为设计示例。仅在本次预览内模拟资源变化，刷新即可复原。社交和商店等入口仅演示信息面板。预览不连接正式账号、服务器或支付接口，也不改动 Cocos 工程。

## 设计文件

[home.js](home.js) 中的 `sections`、`promos`、`state` 对应入口、活动和初始资源。[home.css](home.css) 控制布局与按钮样式。[icons.js](../../shared/icons/icons.js) 提供扁平化矢量图标。体力、金币与星钻使用独立 SVG。文字、角标和操作区域与插画分离。

## 切图与导出

主界面使用 60 张图。48 张专属图由 2 张[横竖屏原画](art/)和 46 张[页面切图](slices/)组成。12 张共享图包含与登录页共用的 5 张[控件图](../../shared/)、与祈愿和图鉴共用的[星钻](../../shared/icons/icon-gem.png)和 6 张 [CommonDialog 公共弹窗图](../../shared/dialog/)。尺寸和九宫格参数登记在 [theme.json](../../theme.json)。

在 `ui-design` 运行 `npm run review:home` 试渲染，检查 `work/moontide/home/review/rebuild.html`。采用待审稿时运行 `npm run accept:home`，同步到客户端用 `npm run export:home`。

运行 `npm run slices` 生成离线预览。打开 `dist/moontide/pages/home/index.html` 查看切图，复制时保留整个 `dist/moontide/`。详见[资源管理说明](../../../../README.md)。

## 生成记录

三幅插画使用内置 imagegen 生成。横屏以用户提供的大厅截图作为构图参考。竖屏使用横屏原画作为输入图。下方保留实际提示词。

### [横版汐月](art/landscape.png)

```text
Use case: stylized-concept
Asset type: final AAA Korean anime RPG home screen illustration layer, 2048x1152, wide horizontal 16:9 full-bleed art. Original finished premium 2D gacha game key visual. Absolutely clean illustration with NO UI, no icons, no text, no border.
Primary request: A stunning original adult woman, a 27-year-old star doll artisan with very long moon-silver flowing hair and luminous aquamarine eyes, lying face-up on a gently rippling midnight-blue mirror of a sea, looking straight up at us with a tender, knowing smile. Direct overhead camera, her head upright to the viewer and slightly tilted toward the right of the picture. She cradles ONE small, very cute black velvet long-eared bunny plush with golden star embroidery, bright button eyes, and a turquoise satin ribbon against her side on the viewer's RIGHT with one elegant gloved hand. Her other relaxed gloved hand raised near her temple on viewer's LEFT, fingertips touching her flowing hair. Elegant opaque fully dressed high-collared deep ink blue glossy satin fantasy gown, long fitted opera gloves, iridescent pleats, fitted bodice with fine antique gold constellation tracery, midnight chiffon, a luminous large cut teal gem brooch at her collarbone. An asymmetric small gold crescent and blue crystal ornament nestled in her hair. Striking beauty, mature graceful features, layered fine lashes, soft lips, sparkling eyes, fine blush, pale warm skin.
Composition: cinematic close overhead portrait from top of head to waist, symmetrical placement with gentle asymmetry in the gesture. Her face is the large magnetic focal point exactly centered horizontally at x50%, y32%, her eyes on the upper third line, her entire head including crown inside the frame. She fills the vertical frame, body continuing OFF the lower edge, hair fans way out on both sides like ribbons dancing in water. Plush and both hands stay inside the middle 55 percent. The outer left and outer right quarters are quieter dark gently rippling indigo water with a few flowing silver strands, soft shadow at bottom. Soft luminous moonlight shining from top middle, a bright ribbon of silvery reflected sky in the water behind her head, elegant scattered pinprick starlight and a handful of tiny floating pale blue flower petals. Prismatic blue specular caustics across water, fabric and hair, deep inky navy shadows, aquamarine and silver rim light, warm gold pinpoint details. Clear areas of dark negative space.
Style: exquisitely polished Korean collectible RPG live wallpaper art, hand-drawn graceful delicate linework, richly shaded anime cel painting with soft airbrushed gradients and lavish painterly glossy fabric reflections, crisp face, exquisite eye rendering, expensive art direction. No typography, no logo, no watermark, no circles or frames. No other people, no extra limbs, no tiny distant figure, no landscape horizon, no 3D or photography.
```

### [竖版汐月](art/portrait.png)

```text
Use case: identity-preserve
Asset type: same anime mobile game wallpaper art, recomposed for a vertical 9:16 portrait phone screen, edge-to-edge. Use the provided original full illustration as the source. Preserve the original character exactly including her beautiful adult face and confident soft expression, her moon hair ornament, hairstyle, skin, pose and costume, the exact same black bunny toy and everything about the rich jewel-toned illustration style. Camera directly overhead. Zoom out a little, extending the reflective midnight water ABOVE her head so the top 15% of the vertical frame is just dark navy ripples and shimmering moonlight with softly scattered flecks. Reveal her gown flowing down to the bottom of frame below her waist. Her head should be centered horizontally, her eyes at y=32% of canvas, face stays the clear focal point with hair flowing to either side. Her raised hand and her whole beloved plush bunny remain inside the portrait picture, tuck the bunny slightly closer so the right edge is quiet, retain dark watery reflections around both sides, shaded folds of blue fabric in the bottom corners. High fidelity to the source. NO text, NO UI, no lettering, no symbols or borders, no extra characters. Single portrait illustration.
```

### [活动插画 · 雪绒兔](art/snowbunny.png)

```text
Use case: stylized-concept
Asset type: original small landscape event banner artwork for an anime game, full bleed wide 2:1 composition with NO lettering.
A luxurious 2D illustrated gacha banner, extremely adorable collectible chibi rabbit doll in an ornate star-princess costume. A close-up from chest to tip of ears, the single bunny with ivory fluffy plush fur, rosy blushing cheeks, two large shining sapphire blue eyes, small smiling mouth, gold crescent tiara with a blue gemstone between the ears, big powder blue satin bow, its paw reaching for a little golden glimmering star. One floppy ear, one upright ear. Intentional asymmetric promotional composition: bunny's whole face is large, centered at 73% horizontal, 50% vertical, fills the RIGHT HALF of the image, with both eyes clearly visible. LEFT HALF must be empty of objects and dark, a beautiful soft gradient from midnight indigo to rich lavender with a few tiny out-of-focus sparkles, kept calm for later text. Dreamy soft peach-pink cherry blossoms framing only the far right behind the bunny and rich warm golden star bokeh and glints near its ears. Painterly anime cel rendering, luminous rim light, fine clean lines and intricate metallic gold filigree, charming high-end Japanese gacha promotional art, superb clarity and contrast even at small size. NO words, NO lettering or symbols, NO interface, no frames, no border, no credits.
```
