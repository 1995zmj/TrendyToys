# 月潮星愿 · 热更新

双击 [index.html](index.html) 查看海边的星月兔。右上角切换检查、本地加载、确认、下载、失败、版本提示和完成。点击「立即更新」或「重新加载」可演示进度，完成后自动前往登录页。预览使用示例数据，不会下载文件。加 `?state=confirm&clean=1` 可隐藏预览控件。

检查版本和加载游戏分包时，轨道上只有往返的星光。界面和音效开始预加载后显示百分比，进度按各阶段的资源项数估算。兔子掌心的星光复用进度条星标，跟随背景一起缩放裁切。

[横屏原画](art/landscape.png) 和 [竖屏原画](art/portrait.png) 以登录页星月兔为参考生成。主题由 [布局脚本](layout.js) 控制。进度条、星标、文字、按钮和插画分别渲染。按钮复用主题九宫格与箭头。启动标志由[登录标题母稿](../login/art/title.png)生成轻量纹理。

在 `ui-design` 运行 `npm run review:hotupdate`，到 `work/moontide/hotupdate/review/` 核对横竖屏与三套状态。确认后运行 `npm run accept:hotupdate`。离线交付使用 `npm run slices`，保留整个主题目录。

运行 `npm run export:hotupdate` 同步 [首包预制体](../../../../../client/assets/resources/ui/hotupdate/hotupdate.prefab) 和贴图。导出时以竖屏为基准生成单个 `Layout`，由 `AdaptiveLayout` 切换横屏背景和位置，自动生成 `HotUpdateBinding`。横屏确认和重试共用一层遮罩，竖屏隐藏。两张原画按原尺寸压为 JPEG，透明控件保留 PNG。首包先于 game 加载，因此共享按钮和箭头单独导入首包并使用独立 UUID。发布需重建主包。
