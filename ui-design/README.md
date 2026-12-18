# 潮玩造物屋 · UI 资源管理

双击 [index.html](index.html) 或 [启动界面工坊.bat](启动界面工坊.bat) 离线查看主题、界面和共享控件。点「切图」可搜索文件名，按页面专属或主题共享筛选，再点缩略图打开原图。

[月潮星愿](themes/moontide/theme.json) 共 76 张不同的定稿切图。[热更新](themes/moontide/pages/hotupdate/README.md) 专属 9 张，[登录页](themes/moontide/pages/login/README.md) 专属 3 张，[主界面](themes/moontide/pages/home/README.md) 专属 48 张。16 张共享图包括 6 张通用控件、6 张公共弹窗素材和 4 张星海列车素材。另有一张生成活动横幅的雪绒兔原画。

## 同一张图放在哪里

| 用途 | 主题共享图 | 页面专属图 |
| --- | --- | --- |
| 设计源 | `themes/moontide/shared/` | `themes/moontide/pages/<id>/art/` 及 `slices/` |
| 离线导出 | `dist/moontide/shared/` | `dist/moontide/pages/<id>/slices/` |
| Cocos 游戏分包 | `client/assets/bundle/game/ui/shared/` | `client/assets/bundle/game/ui/<id>/moontide/` |

三处共享目录都按用途分为 [buttons](themes/moontide/shared/buttons/)、[icons](themes/moontide/shared/icons/)、[decorations](themes/moontide/shared/decorations/)、[dialog](themes/moontide/shared/dialog/) 和 [wish](themes/moontide/shared/wish/)。例如主按钮底图都在 `shared/buttons/nine-enter.png`。设计源另在 `shared/icons/` 保存 SVG 和图标脚本。

[皮肤祈愿](themes/moontide/pages/gacha/README.md)和[人物图鉴](themes/moontide/pages/book/README.md)各引用同样的 6 张共享图，包括星海列车的背景、渐变、四角星、扁平底板，以及与大厅共用的星钻和眼睛。祈愿只获得皮肤，图鉴按人物分组，进度按已拥有的皮肤种数统计。客户端用一个 `WishStage.prefab` 在两页间切换，按[角色配置](../config/wish-characters.json)显示头像和主题色，选中后按需加载对应的 Spine 立绘。离线预览使用 `npm run catalog` 生成的 `shared/wish/roster.js`。角色头像和立绘独立于主题切图，背景与蒙版的生成说明见[美术记录](themes/moontide/shared/wish/PROMPTS.md)。

普通共享图至少由两个页面引用。公共弹窗 `CommonDialog` 有独立的底板、主次按钮、关闭图标、暗幕和标题分隔线，统一登记在 `theme.json` 的 `shared` 中，标记 `component: "CommonDialog"`。当前只有大厅使用这套组件。搜索 `CommonDialog` 可查看全部 6 张图。

热更新先于远程 game 包运行。设计源和离线导出直接引用共享主按钮和箭头，构建时这两张图以独立 UUID 随 9 张专属图放入 [首包](../client/assets/resources/ui/hotupdate/moontide/)。横竖屏原画转为 JPEG，标题用轻量透明纹理。修改登录标题母稿后，需同时重绘热更新页。

## 文件放哪里

```text
ui-design/
  themes/
    catalog.js                  离线索引，随定稿提交
    moontide/                   主题 ID，中文显示名在 theme.json
      theme.json                页面登记、共享 ID、导出文件名与九宫格规格
      shared/
        buttons/                主按钮九宫格、圆形底图
        icons/                  眼睛、兔子和图标源文件
        decorations/            前进箭头
        dialog/                 CommonDialog 的 6 张弹窗切图
        wish/                   星海列车的站台背景、蒙版和两页共用布局
      pages/
        gacha/                  皮肤祈愿交互预览和图层清单
        book/                   人物图鉴预览和图层清单
        hotupdate/              热更新的两张原画、星轨、状态布局与预览
        login/                  登录页
          index.html            交互预览
          README.md             用途、生成记录和修改方法
          art/                  整幅原画和透明标题
          layout.js             登录页可编辑参数
          update-slices.cjs     重绘规则
          manifest.json         定稿图层、位置、图片引用
        home/                   大厅，与登录页平级
          art/                  原画和活动素材
          slices/               页面专属切图，按图标、控件、遮罩等分类
          ...                   预览、布局、重绘规则和定稿清单
  tools/                        共用校验、图集预览与导出工具
  work/<theme>/<page>/          本地草稿、参考图和 review/ 待审稿
  dist/<theme>/shared/          离线预览共用的 PNG
  dist/<theme>/pages/<page>/    页面专属切图、清单和预览
```

主题和页面 ID 使用小写英文，可用短横线连接，中文名称写在清单中。一个页面同时包含横竖屏与不同状态。原画统一命名 `art/landscape.png` 和 `art/portrait.png`。无需复制原画充当切图。登录页所有图都来自原画或共享目录，所以省略了私有 `slices/`。

## Git 取舍

| 文件 | Git | 维护方式 |
| --- | --- | --- |
| 选定的原画、透明标题、SVG、图标源、交互脚本、布局、生成记录 | 提交 | 保留能继续编辑和重建的源文件。手工分层母稿若是唯一来源也应纳管，大文件先确认团队的 Git LFS 或版本化美术存储方案 |
| 定稿 PNG、`theme.json`、`manifest.json`、`themes/catalog.js` | 提交 | 浏览器版本、字体和抗锯齿可能改变切图。保留验收版本，离线首页和 Cocos 直接用它 |
| 导出工具、测试、`package.json`、依赖锁文件 | 提交 | 让变更和工具版本一起可追溯 |
| 客户端实际使用的 PNG、文件与目录的 `.meta`、Prefab、绑定脚本 | 提交到 `client` | 同一次界面改动一起评审。保留原 UUID，项目检出后即可由 Creator 加载 |
| 待审稿、未采纳方案、临时参考、工作副本 | 忽略 | 只放 `work/`。重要母稿不可只保存在本地忽略目录 |
| 预览截图、导出的 HTML / PNG / 清单、自动备份 | 忽略 | 离线导出放 `dist/<主题>/`，正式预制体备份放 `dist/backups/` |
| 本机依赖、日志、构建缓存、密钥 | 忽略 | 依赖用锁文件还原，密钥留在仓库外 |

[忽略规则](.gitignore) 只排除临时目录和输出格式。请勿全局忽略 PNG、JSON、`.meta` 或 `slices/`。已跟踪文件不会因添加忽略规则自动从 Git 移除。

## 日常流程

以下命令在 `ui-design` 中执行。使用 Node.js 20.9 以上，首次重绘、逐像素检查或导出首包前执行 `npm ci`。客户端祈愿测试使用 Node.js 22.18 以上的内置 TypeScript 支持。热更新使用 `sharp` 压缩首包背景并生成透明切图。大厅重绘还需要本机 Chrome 或 Edge，可用 `CHROME_PATH` 指定路径。

| 操作 | 命令 | 结果 |
| --- | --- | --- |
| 检查定稿 | `npm test` | 检查登记、引用、尺寸、重复图片、共享关系和离线索引 |
| 生成待审稿 | `npm run review:hotupdate`、`review:login`、`review:home` 或 `review:wish` | 打开 `work/moontide/<id>/review/` 下的 `index.html` 看图，`rebuild.html` 看组装。wish 同时生成 gacha 和 book 两页 |
| 采用已检查的稿件 | `npm run accept:hotupdate`、`accept:login`、`accept:home` 或 `accept:wish` | 核对待审与原文件摘要，再更新定稿、清单和离线索引。共享控件变化要检查所有使用页面 |
| 手工编辑清单后 | `npm run catalog` | 更新离线索引，再执行 `npm test` |
| 检查透明边和九宫格 | `npm run test:slices` | 检查各个目标尺寸的拼接、留白和四角 |
| 生成离线预览 | `npm run slices` | 从定稿生成 `dist/<theme>/shared/` 和 `dist/<theme>/pages/` |
| 导出正式页面 | `npm run export:cocos` 或 [导出到Cocos.bat](导出到Cocos.bat) | 重建并校验热更新、登录、大厅、公共弹窗及祈愿图鉴预制体。可分别运行 `export:hotupdate`、`export:login`、`export:home` 或 `export:wish` |

**复制离线预览时请保留整个主题目录**，例如 `dist/moontide/`。打开 `pages/<id>/index.html` 浏览切图，打开对应的 `rebuild.html` 查看组装效果。每页导出的 `manifest.json` 中，`images[].file` 以该页面目录为基准，专属图指向 `slices/…`，共享图指向 `../../shared/…`。已有截图保留在页面的 `preview/` 中。

Cocos 同步直接读定稿。运行前保存正在编辑的页面，生成器备份有变化的旧预制体，手工修改不会自动合并。提交前用 `git status --short` 查看改动，按文件选择本次主题、页面和配套客户端资源，避免将无关历史删除一并暂存。

## 增加主题或页面

1. 在 `themes/<id>/theme.json` 登记 `id`、`name`、`pages` 和 `shared`。页面条目包含 `id`、`name` 和相对页面目录的 `cover`。
2. 建立 `pages/<page>/`。参考[登录页清单](themes/moontide/pages/login/manifest.json)，给每个图层分配稳定 ID。图片的 `source` 是页面内唯一存放位置，`file` 是导出文件名，`uses` 记录使用位置。使用相同图片时直接引用原画。
3. 当第二个页面要用同一控件时，把图移入主题的 `shared/` 对应分类，在 `theme.json` 的 `shared` 中登记规格。`file` 相对 `shared/` 填写，例如 `icons/icon-eye.png`。两页各自保留 `id`、`shared: true` 与 `uses`。按钮文案、数值和角标独立编辑。
   接入 `CommonDialog` 的页面引用整套 6 张素材，在 `uses` 里记录 `page: "dialog"`、与素材 ID 一致的 `layer` 和实际尺寸。其他页面无需引用。
4. 运行 `npm run catalog`、`npm test`、`npm run slices`，检查目录和预览。新页面接入 Cocos 时还需配置对应的资源路径、节点生成和绑定测试。

## 淘汰旧图

先核对同主题各页面和动态加载路径，再移除不用的图、清单条目和对应的客户端 `.meta`。移动仍在用的客户端图片时，连同原 `.meta` 一起移动以保留 UUID。运行 `npm run catalog`、`npm run test:slices` 和 `npm run export:cocos` 复查。清理 `dist/` 前先保留截图与回滚备份。离线切图预览可用 `npm run slices` 重建。

离线预览和像素校验共用 [九宫格绘制算法](tools/nine-slice.cjs)。Cocos 图片标识及预制体节点标识由客户端的 [ui-meta.js](../client/tools/ui-meta.js) 生成。
