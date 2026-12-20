# 月潮星愿 · 登录页

[登录页](index.html) · [微信排版](index.html?platform=wechat) · [抖音排版](index.html?platform=douyin) · [主界面](../home/index.html) · [资源库](../../../../index.html)

在设计稿里点击「游客登录」进入大厅预览。眼睛按钮隐藏全部控件，再点画面或按 Esc 可恢复。设计稿只演示界面，不发起授权或写入登录信息。

两幅原画分别适配横竖屏，配合[透明标题](art/title.png)和[布局参数](layout.js)使用。登录页和大厅共用[圆底及按钮九宫格](../../shared/buttons/)、[眼睛和兔子](../../shared/icons/)以及[前进箭头](../../shared/decorations/)。九宫格从 PNG 外沿向内各切 28 px，已包含 16 px 透明留白。版本、按钮文案和提示保留为可编辑的文字节点。

## 切图与导出

[定稿清单](manifest.json) 引用 3 张专属图和 5 张共享图。在 `ui-design` 运行 `npm run review:login`，打开 `work/moontide/login/review/rebuild.html` 检查待审结果。采用时运行 `npm run accept:login`，用 `npm run export:login` 同步到 [login.prefab](../../../../../client/assets/bundle/game/ui/login/login.prefab)。

运行 `npm run slices` 生成离线预览。打开 `dist/moontide/pages/login/index.html` 查看切图，复制时保留整个 `dist/moontide/`。详见[资源管理说明](../../../../README.md)。

[LoginView](../../../../../client/assets/script/game/view/LoginView.ts) 按平台能力显示入口。Web 仅显示「游客登录」，微信和抖音小游戏将一键登录放在首位。客户端需要联网登录才能进入大厅，游客登录凭证保存在当前设备。登录时两个方向的按钮同步禁用，失败后可以重试。版本号来自客户端配置。

## 生成记录

三张独立 PNG 均使用内置 imagegen。竖屏原画参考大厅汐月，横屏以竖屏原画重新构图。按钮和说明文字由客户端独立绘制。

### [竖屏原画](art/portrait.png)

```text
Use case: identity-preserve
Asset type: portrait 9:16 FULL BLEED mobile fantasy game title screen key illustration, NO typography or UI. This is a new scene, same character and exact same intricate high-end Korean mobile RPG anime rendering as the supplied reference.
Character continuity: the same beautiful poised adult star-doll maker, same soft silver-white wavy hair with thin braids, little gold crescent moon and azure jewel hair clip, luminous teal eyes, warm fair skin, slim features, kind gentle smile, glossy midnight blue high-collared star-embroidered long dress and gloves with gold filigree and teal brooch, and the SAME one black plush bunny with long floppy ears with embroidered gold stars, golden cross button eyes, teal satin ribbon. Keep her face and the doll distinctive like the reference.
NEW COMPOSITION, romantic close portrait: now upright at the edge of a moonlit ocean, viewed at eye level in three-quarter view from the waist up, body turned slightly left, glancing back at us with a very slight luminous smile. Her face is large and clear a little right of center at x56%, eyes y39% of the image. Breezy long hair sweeps to the right in a cascade of silver. One hand in a dark glove cradles the black bunny to her chest on the right, its face clearly visible. Her other gloved hand held open on the left, palm up, and a single large glowing golden four-point wishing star hovering above her palm at x27%, y53%, casting beautiful warm light on her face and the bunny. A fine curling luminous filament of gold threaded from the star loops about the composition like a silk thread, a few glowing sparks. A handful of blue hydrangeas in soft focus at lower edges only. Turquoise sea glints, far distant tiny warm lights of an enchanted seaside village on the horizon, soft cobalt moonlight in the clouds. Night sky, sophisticated jewel tones and polished gacha game painterly cel art, brilliant rim light on silky flowing hair, face in very sharp focus, high visual contrast.
Critical space planning: leave the TOP QUARTER (25%) quiet, open and very dark inky navy-blue night sky with subtle sparse stars fading into soft misty clouds. Her head begins below this area. No bright moon or subject up top. Both hands and bunny should be entirely in middle band of composition. Bottom 23% consists of low-contrast dark indigo folds of her flowing skirt and shadow, room for later buttons. No frame, no border, no game interface, absolutely NO logo, NO letters or text. Full-bleed portrait.
```

### [横屏原画](art/landscape.png)

```text
Use case: identity-preserve
Asset type: 16:9 LANDSCAPE full-bleed anime RPG title screen illustration layer without text. Adapt the provided portrait image into its cinematic wide horizontal companion. Preserve the original exquisite hand-painted illustration style, character identity, face, costume detailing, and single black velvet rabbit doll from this portrait. Preserve the exact three-quarter pose and eye contact, soft smile, warm light of a brilliant small four-point golden wishing star hovering just above her open gloved hand.
COMPOSITION: Reframe the same scene with the woman from the waist up occupying the RIGHT 53% of the wide shot, considerably larger within the frame, just a little night sky above her head; place her eyes at x=72%, y=33%, keep the adorable bunny face clearly readable near x=81%, y=65%. Her glowing star must be at x=51%, with her open hand directly below it; hair windswept to the right. Please keep the entire left 40% uncluttered, dark, tranquil and much lower contrast than the character, for a later title and button. Emphasize this dramatic asymmetry. Extend the scene left with the deep midnight navy sky fading to a thin aquamarine horizon, a few pinprick shooting stars, soft atmospheric clouds and a tranquil dark ocean. Small distant village with warm windows nestled near the middle horizon; glints of blue moonlight and delicate silver reflections across midnight water, tiny blurred blue hydrangea blossoms just in the lowest left corner. A fine luminous filament of gold near her hand like one silken thread, a few fireflies. Keep the art clean and the left negative space uncluttered. Natural cinematic lighting with contrast between cool sapphire backlight and a warm glow on her face. NO text, no logo, no border, no interface of any kind, no moon disc, no additional characters. 16:9 wide.
```

### [透明标题](art/title.png)

```text
Use case: logo-brand
Asset type: one exquisite finished title logotype sprite for a luxury moonlit fantasy anime mobile game. Very wide horizontal 3:1 transparent PNG, true alpha, designed to sit on a very dark navy night sky later. No background.
Render the exact five Simplified Chinese characters “潮玩造物屋” as one single bold, exceptionally legible horizontal line. Exact character sequence left to right: 潮 玩 造 物 屋 . The Chinese text is the whole focus, large, ivory WHITE with a subtle pearl warm gold lower edge, a custom high-contrast calligraphic Songti fantasy title, elegantly tapering serif strokes, expressive long swashes at left and right, handsome sophisticated rhythm and strength, crisp silhouette, vivid even when small. Above the title in the center a small elegant stylized emblem combining a slim golden crescent moon cradling the ivory silhouette of a tiny bunny with two long ears, and a brilliant little gold four-point wishing star. A very fine golden orbital thread sweeps loosely through the logo's outer corners with a couple of little diamond glints, balanced, ethereal and delicate. Keep the characters clear and dominant. Small precise widely tracked uppercase English lettering “TRENDY TOYS” centered below the main title in a fine gold serif between two fine gold rules. No other text or punctuation. Visually cohesive clean flat vector-like key art logo for a premium game, masterful optical balance, clean cutout edges. No chunky extrusion, no chunky outline, no black drop shadows, no plaque, no background shapes, no scenery, no characters aside from the tiny bunny silhouette. Entire design inside the frame with tiny clear margins. Alpha transparent background.
```
