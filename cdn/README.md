# 本地 CDN 服务

`cdn/` 只负责起一个静态 HTTP 服务，把 `cdn/hotupdate/` 暴露出去。
资源的生成、版本管理都在客户端打包/发布工具里完成。

## 目录

```text
E:\workspace\TrendyToys\cdn\
├─ server.js
├─ start.bat
├─ README.md
└─ hotupdate\                  # 要热更的资源（客户端工具产出）
   ├─ version.json
   └─ game\
      ├─ config.<hash>.json
      ├─ index.<hash>.js
      ├─ import\
      └─ native\
```

`cdn/hotupdate/` 已在 `.gitignore` 里排除，只保留 `.gitkeep`。

## 资源怎么进来

构建和发布已经拆开：

**只改资源（prefab / 音频 / 贴图）时：**

```bat
# 1. 只构建 game bundle，不改 CDN
client\tools\build-hotupdate.bat

# 2. 只发布到 cdn/hotupdate，不构建
client\tools\publish-hotupdate.bat
```

**完整主包发布时：**

```bash
cd E:\workspace\TrendyToys\client
node tools/publish-bundle.js --build build/web-mobile --out ../cdn/hotupdate
```

`publish-bundle.js` 也支持完整构建产物：

```bash
node tools/publish-bundle.js --build build/web-mobile --out ../cdn/hotupdate
```

也可以发布到 `cdn/hotupdate` 后手动复制：

```bat
xcopy client\dist\hotupdate cdn\hotupdate /E /Y
```

## 启动

双击：

```text
E:\workspace\TrendyToys\cdn\start.bat
```

或：

```bash
cd E:\workspace\TrendyToys
node cdn/server.js
```

默认端口 `8080`，读取 `cdn/hotupdate`。换端口：

```bash
node cdn/server.js --port 8123
cdn\start.bat 8123
```

## 提供的地址

| 请求 | 文件 |
|---|---|
| `/version.json` | `cdn/hotupdate/version.json` |
| `/trendytoys/version.json` | 同上 |
| `/remote/game/...` | `cdn/hotupdate/game/...` |
| `/game/...` | 同上（兼容别名） |

`/` 返回当前 `version.json` 内容。

## 注意

- CDN 不提供 Web 主包，主包由客户端自己的 Web 服务提供。
- 客户端构建/发布时，`settings.assets.server`、`hotUpdate.versionUrl`、
  `version.json` 的 `game.baseUrl` 要指向这个 CDN 的地址和端口。
- 换端口后要同步改客户端侧的地址，再重新构建/发布。
- 资源目录可以覆盖：

  ```bash
  node cdn/server.js --root cdn/hotupdate
  ```
