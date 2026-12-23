# Web 测试站部署

## 打开私有测试站

1. 按[部署说明](../../deploy/README.md)准备 Workbench CLI 和本机配置，双击 [start-test.cmd](../../deploy/start-test.cmd)。
2. 等待窗口显示 `Private test ready`，在同一台电脑打开[玩家客户端](http://127.0.0.1:17890/trendytoys/app/)或[管理后台](http://127.0.0.1:17890/admin/)。预览地址固定为 `http://127.0.0.1:17890`，请保留原地址和端口，不能改用 `localhost`。
3. 测试期间保持窗口打开，结束时按 `Ctrl+C`。

启动时，预览脚本会对比本机与云端的客户端、热更资源和管理后台文件指纹。一致后才会启动本机静态文件服务。若提示 `Web files differ from the deployed release`，请核对 `client/build/test-site` 和 `backend/admin-web` 是否与当前发布版本匹配，使用匹配的文件重新启动。

## 站点布局

| 浏览器路径 | 用途 |
|---|---|
| `/trendytoys/app/` | Cocos Web Mobile 调试包 |
| `/trendytoys/version.json` | Oops 热更清单 |
| `/trendytoys/remote/game/` | Cocos 版本化资源包 |
| `/game-api/readyz` | Node.js 与 PostgreSQL 就绪检查 |
| `/game-api/v1/` | 玩家和后台业务请求 |
| `/admin/` | 管理后台 |

预览脚本通过 Workbench CLI 将同源 `/game-api/` 请求送到测试服。云端预览程序访问仅监听 `127.0.0.1:17880` 的 Nginx，Nginx 去掉 `/game-api/` 前缀后转发给 Node.js。服务端通过连接池直连 PostgreSQL，浏览器无需数据库连接信息。

## 全量构建

在仓库根目录执行。先按[客户端初始化](../README.md#初始化开发环境)准备依赖并关闭当前工程的编辑器窗口。PowerShell 示例使用本机 Cocos Creator 3.8.8，可按安装路径替换。

```powershell
$editor = 'C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe'
$project = (Resolve-Path 'client').Path
$build = Join-Path $project 'build-config\web-mobile.json'
& $editor --project $project --build "configPath=$build" | Out-Host
if ($LASTEXITCODE -notin 0, 36) { throw 'Creator 构建失败' }
node client/tools/prepare-web-hot-update.js --build build/web-mobile --stage-test build/test-site
if ($LASTEXITCODE -ne 0) { throw '测试站整理失败' }
node deploy/package.mjs
```

- 使用 `debug=true`、`md5Cache=true` 的 [Web 预设](../build-config/web-mobile.json)。构建阶段可将资源服务器留空，导出站点时再写入相对路径。
- `--build` 与 `--stage-test` 均相对 `client/`。同源导出模式要求新的输出目录，不改动原始构建。请勿先执行本机 CDN 的 `--server` 整理步骤。
- 重新发布可使用新路径，例如 `node client/tools/prepare-web-hot-update.js --build build/web-mobile --stage-test build/test-site-02`，然后运行 `node deploy/package.mjs .scratch/tt-deploy client/build/test-site-02`。发布工具的参数相对仓库根目录。
- 使用上述自定义目录发布后，在仓库根目录运行 `node --env-file=deploy/.env.local deploy/preview.mjs client/build/test-site-02` 启动预览。`start-test.cmd` 默认读取 `client/build/test-site`。
- 发布工具会将服务端、管理后台和主包打入发布包，将远程资源另存为 `assets.tar.gz`。将同一批次的两个压缩包和校验信息交给[服务器部署脚本](../../deploy/linux/deploy.sh)。初始化和数据库部署步骤见[服务端说明](../../backend/README.md)。

## 资源与验收

Cocos 在 `settings.assets.server` 后拼接 `remote/<bundle>/config.<version>.json`。导出后该字段为 `/trendytoys/`，清单的 `game.baseUrl` 则为 `/trendytoys/remote/game/`。两者共同定位相同版本的配置和脚本。私有预览对所有响应设置 `Cache-Control: no-store`。

预览启动后，另开一个 PowerShell 7 窗口检查测试服就绪状态和本机静态资源。访问本机地址时跳过系统代理。

```powershell
$site = 'http://127.0.0.1:17890'
Invoke-RestMethod -NoProxy "$site/game-api/readyz"
$manifest = Invoke-RestMethod -NoProxy "$site/trendytoys/version.json"
Invoke-WebRequest -NoProxy "$site/trendytoys/app/" -Method Head
Invoke-WebRequest -NoProxy "$site$($manifest.game.baseUrl)config.$($manifest.game.version).json" -Method Head
```

浏览器打开玩家客户端，检查控制台的 `[Environment] test` 与当前站点一致，确认游客可登录，进入大厅可打开积分明细和祈愿页面。登录和积分操作会写入云端测试库，与本机开发库相互独立。

## 其他目标

- 本地项目预览连接独立的开发库。联调热更新见[本地热更测试](./本地热更测试.md)。
- 单独部署资源服务器时，确保网关、清单和远程包都配置为目标环境的地址。资源先上传，清单最后切换。保留旧版本资源便于回滚。
- 微信和抖音小游戏需要显式的 HTTPS 网关和下载域名；私有 Web 调试地址无法直接用于真机。正式包仍要求独立的 HTTPS 网关和资源服务器，详见[打包流程](./打包流程.md)。
