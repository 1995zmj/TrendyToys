# client/tools

热更相关脚本都放在这里。

## 构建 / 发布

| 文件 | 用途 |
|---|---|
| `build-hotupdate.bat` | 只构建 `game` bundle，不改 CDN |
| `build-hotupdate.js` | 上面的 Node 实现（`--run` 调 Cocos CLI） |
| `publish-hotupdate.bat` | 只把已构建的 bundle 发布到 `cdn/hotupdate` |
| `publish-bundle.js` | 发布已构建的 bundle；支持 `build/hotupdate-bundle` 和 `build/web-mobile` |

标准两步：

```text
client\tools\build-hotupdate.bat
client\tools\publish-hotupdate.bat
```

发布完整构建：

```text
client\tools\publish-hotupdate.bat --build build/web-mobile
```

## 完整构建兜底

| 文件 | 用途 |
|---|---|
| `prepare-web-hot-update.js` | 完整构建没把 `game` 放 `remote/` 时修正产物 |

## 本地服务

| 文件 | 用途 |
|---|---|
| `dev-cdn.js` | 同时提供主包 + CDN 的本地服务（根目录 `cdn/server.js` 只提供 CDN） |

## 预制体

| 文件 | 用途 |
|---|---|
| [导出到Cocos.bat](../../ui-design/导出到Cocos.bat) | 导出月潮星愿热更新、登录和大厅预制体 |
| `rebuild-moontide-hotupdate.js`、`import-moontide-hotupdate.js` | `npm run ui:hotupdate` 生成首包预制体，压缩横竖屏背景，首包图片的 UUID 独立于 game 包 |
| `import-moontide-images.js` | 同步定稿切图、共享图和九宫格边距，沿用已有 UUID |
| `ui-meta.js` | 生成 Cocos 图片、目录的元数据和预制体节点标识 |
| `rebuild-moontide-login.js`、`rebuild-moontide-home.js` | 分别重建登录和大厅预制体 |
| `rebuild-moontide-dialog.js` | 读取主题中的 CommonDialog 组件登记，可通过 `npm run ui:dialog` 独立同步和重建弹窗 |
| `gen-hotupdate-prefab.js` | 生成备用的旧版热更启动页 |
| `prefab-builder.js` | 极简 prefab 构造工具 |

在 `client` 下运行 `npm run ui:login` 或 `npm run ui:home`，从[定稿资源](../../ui-design/themes/moontide/)同步对应页面。登录页 3 张专属图保存在 `ui/login/moontide/`，大厅 49 张专属图保存在 `ui/home/moontide/`。两页共用 [ui/shared](../assets/bundle/game/ui/shared/) 的 5 张图。大厅导出时还会重建 [CommonDialog](../assets/bundle/game/ui/shared/dialog/CommonDialog.prefab)，该组件的 6 张图位于 `ui/shared/dialog/`。移动客户端图片时请保留相应的 `.meta`。

可单独运行 `node --test tools/island-pages.test.js`，校验热更页、登录页和大厅的节点与图片引用。`npm run ui:sync` 仅生成离线预览，复制时保留整个 `ui-design/dist/moontide/` 目录。

## 构建配置

构建配置在 `client/build-config/`：

- `web-mobile.json` — 完整 Web 构建
- `hotupdate-bundle.json` — 只构建 `game` bundle
- `bytedance-mini-game.json` — 抖音小游戏
