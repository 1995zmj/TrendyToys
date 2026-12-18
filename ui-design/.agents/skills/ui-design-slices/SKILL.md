---
name: ui-design-slices
description: 为 ui-design 主题资源库制作、复用和检查界面切图。适用于按主题和页面管理 PNG、共享控件、九宫格、横竖屏预览及图层引用的工作。
---

# 主题界面切图

从 `ui-design` 目录运行以下命令，Windows 可用 `npm.cmd`。先查看 [资源管理说明](../../../README.md) 和目标页面说明。仅要求分析或检查时保持只读，设计或预览阶段只改设计目录。用户要求同步客户端时再执行正式导出。

## 设计源和引用

- 从 `index.html` 查看相近页面和共享控件。按用途、颜色、圆角、透明度和交互状态比较，优先复用已有图标和匹配的底图，保留警告、禁用、选中等有意义的差异。
- 在 `themes/<主题>/theme.json` 登记页面和公共图。原画、专属图及图层清单分别放在 `pages/<页面>/art/`、`slices/` 和 `manifest.json`。同页 ID 唯一且稳定。文字、进度、角标和动态数值独立编辑，背景沿用原图。
- 两个以上页面共用同一张图时，在主题 `shared/` 对应分类中只保留一份。公共图的 `file` 相对 `shared/`，各页清单通过 `id`、`shared: true` 和 `uses` 引用。页面专属图通过相对页面目录的 `source` 指向设计源。
- 公共弹窗的 6 张切图归入 `shared/dialog/`，在 `theme.json` 标注 `component: "CommonDialog"`。引用该组件的页面登记整套切图，用 `uses[].page: "dialog"` 记录使用场景。组件仅有一个使用页面时仍归入共享目录，普通共享图保留至少两个页面引用的检查。
- 使用 [九宫格绘制算法](../../../tools/nine-slice.cjs) 预览可重复面板、按钮和进度条。横向模板保持高度，双向模板可改变宽高。圆形及不可重复的图案保留整图。月潮星愿九宫格边距从 PNG 外沿起算，已含每侧 16 px 留白，`uses` 中的尺寸不含留白。

## 生成和检查

1. 只读检查使用 `npm run audit:slices` 和 `npm run test:slices`。若缺少渲染依赖，按资源管理说明安装。新增页面时同步维护交互预览、清单、页面说明和重绘脚本，运行 `npm run catalog` 刷新离线索引。
2. 热更新、登录和大厅分别使用 `npm run review:hotupdate`、`npm run review:login` 和 `npm run review:home` 重绘。祈愿与图鉴共用 `shared/wish/` 下的素材，使用 `npm run review:wish` 同步生成两页，角色交由客户端的 Spine 组件绘制。在 `work/moontide/<页面>/review/` 核对实际尺寸、长短控件、接缝、阴影和文字位置。采用已检查的稿件时运行对应的 `accept:hotupdate`、`accept:login`、`accept:home` 或 `accept:wish`。公共控件有变化时检查所有引用页面。
3. 运行 `npm run test:slices` 和 `npm run slices`，打开 `dist/<主题>/pages/<页面>/index.html` 和 `rebuild.html` 查看切图与横竖屏组装效果。复制时保留整套主题目录及 `shared/`。仅在用户要求清理时，核实引用与生成来源，移除确认废弃的文件，保留手工素材、设计源与备份。
4. 需要同步月潮星愿客户端时运行 `npm run export:cocos`，核对预制体检查结果。热更新首包须独立于远程 game 包。交付时给出预览路径、共享和九宫格检查结果，说明尚未验证的部分。
