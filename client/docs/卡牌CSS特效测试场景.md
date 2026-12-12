# 卡牌 CSS 全息特效测试场景

日期：2026-12-10

把 [pokemon-cards-css](https://github.com/simeydotme/pokemon-cards-css) 的
22 种 rarity 全息配方移植到 Cocos Creator 3.8.8，并做成一个可以直接浏览、
拖动测试的独立场景。

## 打开方式

1. 用 Cocos Creator 3.8.8 打开 `client` 工程；
2. 打开场景 `assets/scenes/card-effects.scene`；
3. 直接点预览（不需要登录、热更或后端）。

场景不依赖 `Main` / Oops 启动流程，也不改动现有 `main.scene` 与
`UIConfig`。它是开发期验证场景，运行时会自建 Canvas 下的节点。

> 如果要打包后在包里进入该场景，需要把 `card-effects.scene` 勾进构建场景
> 列表，或调用 `director.loadScene('card-effects')`。编辑器里直接打开场景
> 预览不受影响。

## 交互

- 每张卡默认自动扫光：pointer 沿李萨如轨迹移动，卡面轻微呼吸倾斜；
- 手指/鼠标按住某张卡拖动：光照跟随指针，卡面做 ±12° 的伪 3D 倾斜；
- 松手后自动回正并继续扫光；
- **轻点任意卡打开全屏大卡详情页**（见下节）；
- 底部 `‹ / ›` 翻页，3 页共 22 张卡；
- 顶部显示 FPS，方便评估特效开销。

## 大卡详情页

轻点列表里的卡片会打开全屏详情页，大卡从 500×698 弹出展示：

- 背景压暗，按当前卡牌的主色绘制环境柔光；
- 大卡背后 18 道光芒缓慢旋转，外围光环呼吸缩放；
- 打开瞬间有一圈冲击波从卡中心扩散并淡出；
- 大卡周围 24 颗浮游光点明暗闪烁、缓慢漂移；
- 大卡本身仍可按住拖动，查看全息光照与 2.5D 倾斜；
- 顶部显示卡牌名称、英文 rarity，底部显示 `rarity · 配方 mode`；
- 点击背景或右上角 `×` 关闭。

每种效果在 `EFFECTS` 里带一个 `tint`，详情页的光芒、光环、光点都使用
这个主色（例如金色秘藏是金色、宇宙闪卡是蓝色、彩虹闪卡是粉紫色）。

## 验证

已在 Cocos Creator 3.8.8 预览中实际运行，并用无头 Chrome 截图检查过：

- 22 张卡都能正常创建材质、加载纹理并渲染；
- 3 页翻页、FPS 显示正常；
- 750×1334 与 16:9 预览窗口下，标题、翻页和说明都在可视区域内；
- 未出现 Shader 编译错误或资源加载错误。

## 效果清单

| Page | 名称 | CSS rarity | Shader mode | foil 纹理 |
|---|---|---|---|---|
| 1 | 普通卡 | `basic` | 0 | - |
| 1 | 普通闪卡 | `rare holo` | 1 | - |
| 1 | 反向闪卡 | `reverse holo` | 2 | - |
| 1 | 彩虹闪卡 | `rare rainbow` | 3 | `illusion-mask.png` |
| 1 | 异画彩虹 | `rare rainbow alt` | 4 | - |
| 1 | 宇宙闪卡 | `rare holo cosmos` | 5 | cosmos 三件套 |
| 1 | 光辉闪卡 | `radiant rare` | 6 | `trainerbg.png` |
| 1 | 惊奇稀有 | `amazing rare` | 7 | - |
| 1 | 金色秘藏 | `rare secret` | 8 | `geometric.png` |
| 2 | 亮闪稀有 | `rare shiny` | 9 | `illusion.png` |
| 2 | 亮闪 V | `rare shiny v` | 10 | `illusion.png` |
| 2 | 亮闪 VMAX | `rare shiny vmax` | 11 | `vmaxbg.jpg` |
| 2 | 皮卡丘特闪 | `swsh12pt5-160` | 12 | `illusion-mask.png` |
| 2 | 训练家全图 | `rare ultra` (supporter) | 13 | `trainerbg.png` |
| 2 | 画廊全息 | `trainer gallery rare holo` | 14 | - |
| 2 | 画廊金闪 | `trainer gallery secret` | 15 | `geometric.png` |
| 2 | 画廊 VMAX | `rare holo vmax` gallery | 16 | - |
| 2 | 画廊 V | `rare holo v` gallery | 17 | `illusion.png` |
| 3 | V 全图 | `rare ultra` | 18 | `illusion.png` |
| 3 | VMAX | `rare holo vmax` | 19 | `vmaxbg.jpg` |
| 3 | V | `rare holo v` | 20 | - |
| 3 | VSTAR | `rare holo vstar` | 21 | `ancient.png` |

CSS 里的 `mix-blend-mode` / `background-blend-mode` / `filter` 均已在
`card-css-holo.effect` 中显式实现，包括 multiply、screen、overlay、darken、
lighten、color-dodge、color-burn、hard-light、soft-light、difference、
exclusion、hue、saturation、color、luminosity。

## 文件

```text
assets/
├─ scenes/
│  └─ card-effects.scene              测试场景（Canvas 上挂 CardCssEffectLab）
├─ script/effects/
│  ├─ CardCssEffectLab.ts             加载资源、分页、创建 22 张卡
│  └─ CardCssCard.ts                  单卡自动扫光 / 拖动倾斜 / uniform 更新
└─ resources/card-effects/
   ├─ effect/card-css-holo.effect     22 种配方合一的 UI Shader
   ├─ cards/                          6 张示例卡图（245×342）
   └─ textures/                       glitter / foil / cosmos 等参考纹理
```

## 实现要点

### 一份 Shader 覆盖 22 种配方

`card-css-holo.effect` 的 `mode` uniform 选择配方，避免 22 个 effect 文件。
片元里完成：

1. 采样 `cc_spriteTexture` 得到卡面；
2. 按 mode 叠加 shine / shine::before / shine::after；
3. 计算 `.card__glare`；
4. 用 CSS 的 alpha 合成公式与卡面混合，直接输出合成后的不透明卡图。

因此不需要 `Mask`，也不依赖 stencil；圆角由片元里的 SDF 处理。

### CSS 变量 → uniform

| CSS | Shader |
|---|---|
| `--pointer-x/y` | `pointer` (0..1) |
| `--background-x/y` | `background` (0..1) |
| `--card-opacity` | `cardOpacity` |
| rarity 配方 | `mode` |
| 随机种子 | `seed` |
| 卡面宽高比 | `aspect` |
| 整体强度 | `boost` |

`CardCssCard` 每帧把 pointer / background 写进材质；拖动时 pointer 由触摸
在卡面局部坐标的归一化位置得到。

### 坐标方向

Cocos 的 `uv0.y` 在贴图顶部为 0，而 CSS 渐变与 pointer 用 y-up。Shader 里
先 `uv = vec2(uv0.x, 1.0 - uv0.y)` 再参与所有数学计算，卡面仍用原始
`uv0` 采样，所以卡图正向、插画窗口（`inset(9.85% 8% 52.85% 8%)`）和
光照方向都与 CSS 一致。

### 纹理

- `illusion.png` / `illusion-mask.png` / `geometric.png` / `ancient.png`：
  黑白几何 foil，按 CSS 的 `background-size` 百分比重复采样；
- `glitter.png`：黑色底 + 白色碎钻；
- `cosmos-*.png`：宇宙闪卡三层星空；
- `vmaxbg.jpg` / `trainerbg.png`：VMAX / 训练家底纹。

所有采样都用 `fract()` 手动平铺，贴图本身保持 CLAMP，兼容 WebGL1 的
NPOT 纹理限制。

## 踩到的坑

1. **动态合图会破坏 `uv0`**
   卡面 SpriteFrame 默认 `packable = true`，会被动态合图塞进 2048 图集，
   `uv0` 变成图集里的子矩形。Shader 里所有程序化纹样、插画窗口和渐变
   都假设 `uv0` 是 0..1，结果会被压扁成色块。解决：
   ```ts
   frames.forEach((frame) => { frame.packable = false; });
   ```
   卡面本身仍用 `uv0` 采样 `cc_spriteTexture`，所以卡图不受影响。

2. **Cocos 的 `uv0.y` 顶部为 0**
   CSS 的渐变与 pointer 坐标是 y-up。Shader 里先
   `uv = vec2(uv0.x, 1.0 - uv0.y)`，再参与所有计算；卡面仍用原始
   `uv0` 采样。

3. **16:9 预览窗口会裁掉底部**
   设计分辨率是 750×1334（fitWidth），桌面预览可视高度通常只有 ~1178。
   `CardCssEffectLab` 会在 `canvas-resize` 时把 `lab-root` 整体缩放到
   `min(1, visibleW/750, visibleH/1334)`，保证翻页和说明始终可见。

4. **自定义 sampler 必须用 `/texture` 子资源路径**
   `resources.load('.../glitter', Texture2D)` 拿到的是 ImageAsset；
   Texture2D 在 `.../glitter/texture`。SpriteFrame 同理用
   `.../spriteFrame`。

5. **多层混合要逐步钳制到 [0,1]**
   CSS 的 `filter` 与 blend 输出会被浏览器钳制。Shader 里如果放任
   brightness/contrast/color-dodge 叠到 >1，会让整张卡过曝发白。
   `blendColor`、`bright`、`contrastC`、`satC` 都做了 clamp，
   并对部分偏亮的配方额外降低了 shine 的 alpha。

## 素材与授权

- CSS 配方与参考纹理来自 **pokemon-cards-css**（作者 Simon Goellner，
  GPLv3）；示例卡图来自 pokemontcg.io / Pokémon 官方素材。
- 这些素材只用于本地开发测试，**不要随正式包发布或商用**。
- 正式接入时建议替换成项目自己的卡图与程序化 foil/glitter 纹理，或确认
  授权后再使用。

## 后续接入

- 现在场景运行时自建节点，只适合开发验证；如果要做成游戏内界面，按项目
  约定改成 prefab + `UIConfig` 注册 + `oops.gui.open`。
- 真实卡池可以把 rarity 映射到 `mode`，把 `CardCssCard` 的均匀材质逻辑
  抽成可复用组件，挂到图鉴 / 详情卡的卡面 Sprite 上。
- 低端机建议：列表页只给稀有卡常驻特效，普通卡触摸后再激活；或按 rarity
  预生成材质，避免每张卡每帧写 uniform。
