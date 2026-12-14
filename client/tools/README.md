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
| [导出到Cocos.bat](../../ui-design/导出到Cocos.bat) | 导出正式热更、登录和大厅预制体 |
| `sync-island-ui.js` | 同步独立预览场景的布局和图片 |
| `gen-hotupdate-prefab.js` | 生成备用的旧版热更启动页 |
| `prefab-builder.js` | 极简 prefab 构造工具 |

重新导出后，在 `client` 下运行 `node --test tools/island-pages.test.js tools/island-preview.test.js`，检查三个正式页面的节点、图片引用和独立预览场景。

## 构建配置

构建配置在 `client/build-config/`：

- `web-mobile.json` — 完整 Web 构建
- `hotupdate-bundle.json` — 只构建 `game` bundle
- `bytedance-mini-game.json` — 抖音小游戏
