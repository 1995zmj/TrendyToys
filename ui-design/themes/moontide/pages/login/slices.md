# 月潮星愿 · 登录页切图

在导出的 `moontide/pages/login/` 下打开 [index.html](index.html) 查看 8 张切图，打开 `rebuild.html` 切换横竖屏。组装预览默认显示游客入口，平台登录按钮保留在[图层清单](manifest.json)中。

- `slices/` 只存放两张背景和一张透明标题。
- [主题共享目录](../../shared/) 提供圆底、主按钮九宫格、眼睛、兔子和前进箭头。主按钮从 PNG 外沿各切 28 px，已含每侧 16 px 透明留白。
- 导出清单中的 `images[].file` 相对当前页面目录定位。复制时保留整个 `moontide/` 目录，避免丢失共享图。
