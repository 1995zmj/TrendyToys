# Web 端热更构建

Web 端的热更链路：

```text
game 勾 Is Remote → Cocos 构建 → 主包 + remote/game → 发布 version.json → CDN → 浏览器加载
```

## 标准流程

1. 选中 `assets/bundle/game` → Inspector → **Web → Is Remote** ✓
   （要发热更新到微信/抖音，**Mini Game** 标签也勾上）
2. 在构建面板开启 **MD5 Cache**，Include Bundles 勾选 `game`。调试模式开启时生成测试包，关闭时生成正式包。
3. 全量构建后按第 2 节执行 `prepare`，设置对应环境的 CDN 和版本地址。
4. 检查 `build/web-mobile/remote/game/` 和
   `src/settings*.json → assets.remoteBundles` 是否包含 `game`
5. 发布 `version.json` 到 `cdn/hotupdate`
6. 启动 `cdn\start.bat`

Creator 预览连接本机游戏服务并跳过远程热更。测试热更新时使用构建好的 Web 主包，其游戏服务器由[构建时的调试模式](../README.md#自动选择游戏服务器)决定。

## 1. 构建

### 1.1 先把 game 配成远程 Bundle

1. Cocos Creator 3.8.8 打开 `E:\workspace\TrendyToys\client`。
2. 资源管理器选中 **`assets/bundle/game`**。
3. 右侧 **Inspector** 确认：
   - **Is Bundle**：✓
   - **Bundle Name**：`game`
   - **Bundle Priority**：`7`
   - **Target Platform → Web**：**Is Remote** ✓
   - 如果也要发热更新到微信/抖音，切到 **Mini Game** 标签，同样勾选 **Is Remote**
   - 修改后点右上角绿色勾保存
4. 重新构建后，产物里的 `game` 应该在 `remote/game/`，并且在
   `src/settings*.json` 的 `assets.remoteBundles` 里。

> 这是 3.8.8 里最可靠的远程包开关。手改 `.meta` 的 `isRemoteBundle` 或在
> CLI 配置里写 `bundleConfigs[{isRemote:true}]` 不一定生效，以 Inspector 的
> per-platform **Is Remote** 为准。

### 1.2 构建面板（全量主包）

1. 菜单 **项目 → 发布 → X-Application → Web Mobile**。
2. 关键选项：
   - **发布路径**：`build`，输出目录名 `web-mobile`；
   - **初始场景**：`main.scene`；
   - **参与构建场景**：勾选 `main`；
   - **Bundles**：勾选 `game`（已在 1.1 配成远程包）；
   - **MD5 Cache**：**必须勾选**（否则没有 `config.<hash>.json`）；
   - **Resource Server Address** 可留空，在第 2 节用 `--server` 指定 CDN 站点根。
   - **Main Bundle Is Remote**：不勾；
   - **useBuiltinServer**：不勾；
   - **调试模式** 勾选时使用当前站点的 `/game-api`。私有测试服见 [Web 测试部署](./Web测试部署.md)。正式包先配置独立的 `config.prod.httpServer`，再取消勾选。
3. 点 **Build**。

> 也可以点构建面板右上角的 **Import build config**，选择
> `client/build-config/web-mobile.json`。这份配置已经包含：
> `debug: true`、`md5Cache: true`、`mainBundleIsRemote: false`、
> `useBuiltinServer: false`，`server` 留空。
> 注意：它不包含 Inspector 里的 per-platform **Is Remote**，那一步仍要在 1.1 做。

> 构建后检查：
> ```text
> build/web-mobile/remote/game/config.<hash>.json
> build/web-mobile/src/settings.<hash>.json → assets.remoteBundles 包含 "game"
> ```
> 第 2 节的 `prepare` 会补齐远程包配置。执行后请复查这两项。

### 1.3 命令行（可复现）

```bash
"D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "E:\workspace\TrendyToys\client" \
  --build "configPath=E:\workspace\TrendyToys\client\build-config\web-mobile.json"
```

`build-config/web-mobile.json` 已固定：

- 平台 `web-mobile`
- 调试模式 `debug: true`，使用 `test` 的游戏网关。正式构建请复制预设，将副本的 `debug` 改为 `false` 并用 `configPath` 引用副本。
- `md5Cache: true`（生成 `config.<hash>.json`，支持多版本并存）
- 输出 `build/web-mobile`

## 2. 整理远程包与热更地址

每次全量构建后执行一次。测试包要在本机验证热更时，显式指定回环 CDN。

```bash
cd client
node tools/prepare-web-hot-update.js --build build/web-mobile --server http://127.0.0.1:8080/
```

脚本按构建产物的 `settings.engine.debug` 选择对应组，保持游戏 API 配置不变。

1. 将仍在 `assets/game` 内的分包移到 `build/web-mobile/remote/game`
2. `settings.assets.remoteBundles += "game"`
3. `settings.assets.server = http://127.0.0.1:8080/`
4. 设置 `config.test.hotUpdate.versionUrl` 为 `http://127.0.0.1:8080/trendytoys/version.json`。可用 `--version-url` 覆盖。

正式包使用 HTTPS CDN 站点根，结尾带 `/`。远程 CDN 需要在相应环境配置版本文件地址，或用 `--version-url` 指定。以下正式包示例更新 `config.prod.hotUpdate.versionUrl`。

```bash
node tools/prepare-web-hot-update.js \
  --build build/web-mobile \
  --server https://cdn.example.com/trendytoys/ \
  --version-url https://cdn.example.com/trendytoys/version.json
```

> 引擎实际请求 `${server}remote/game/config.<hash>.json`，所以 CDN 上要保留 `remote/` 这一层。

## 3. 发布 version.json

直接输出到根目录 CDN 的资源文件夹：

```bash
node tools/publish-bundle.js --build build/web-mobile --out ../cdn/hotupdate
```

输出到 `E:\workspace\TrendyToys\cdn\hotupdate\`：

```text
cdn/hotupdate/
├─ version.json
└─ game/
   ├─ config.<hash>.json
   ├─ index.<hash>.js
   ├─ import/...
   └─ native/...
```

> `--out` 是相对 `client/` 解析的，所以 `../cdn/hotupdate` 就是仓库根目录下的 `cdn/hotupdate`。

`version.json` 里的 `game.baseUrl` 用于客户端加载前校验 config 是否存在，
避免引擎在 404 时静默回退到主包 `bundleVers` 里的旧版本。

### 3.1 只打热更资源（不重建主包）

只改 prefab / 音频 / 贴图时，用 Bundle-only 构建。**构建和发布已经拆成两步**，
构建不会修改 CDN，发布不会构建。

#### 3.1.1 构建

双击：

```text
client\tools\build-hotupdate.bat
```

或命令行：

```bash
cd E:\workspace\TrendyToys\client
node tools/build-hotupdate.js --run \
  --editor "D:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe"
```

脚本按 `build-config/hotupdate-bundle.json` 构建 `game` bundle，并调用 Oops 热更插件生成待核对的版本清单。

产物：

```text
build/hotupdate-bundle/assets/game/config.<hash>.json
build/hotupdate-bundle.hotupdate/version.json
```

构建不会复制到 `cdn/hotupdate`，也不会改写已发布的 `version.json`。

#### 3.1.2 发布

双击：

```text
client\tools\publish-hotupdate.bat
```

或命令行：

```bash
cd E:\workspace\TrendyToys\client
node tools/publish-bundle.js \
  --build build/hotupdate-bundle \
  --out ../cdn/hotupdate
```

它只做发布：

1. 从 `config.<hash>.json` 读版本号
2. 复制 bundle 到 `cdn/hotupdate/game/`
3. 重写 `cdn/hotupdate/version.json` 和 `trendytoys/version.json`

> `publish-bundle.js` 也支持完整构建的产物：
> `--build build/web-mobile` 会自动找 `remote/game`。

仅构建资源时，游戏服务器仍由主包选择。发布到远程 CDN 时可加 `--origin https://cdn.example.com/trendytoys/`，换成主包对应的 CDN 根地址，避免生成的 `game.baseUrl` 指向本机。

注意：

- 只适合资源改动；**脚本改动仍然必须重新构建主包并抬高 `minClientVersion`**。
- Creator 3.8.8 单包模式跳过常规的构建后钩子。`build-hotupdate.js` 会在构建成功后调用插件，构建失败则停止。首次在空目录构建时可能记录找不到缓存设置，完成后会生成 `src/settings.json`。
- 旧 hash 文件由发布脚本保留，回滚仍然只切 `version.json`。

### 3.2 构建面板手动打 Bundle（不重建主包）

1. 资源管理器选中 **`assets/bundle/game`** 文件夹。
2. 属性检查器确认已勾选 **配置为 Bundle**：
   - Bundle 名称：`game`；
   - Bundle 优先级：`7`；
   - 目标平台：选 Web 手机端对应的配置（没有就点编辑按钮，打开
     **项目设置 → Bundle 配置** 新建/修改）；
   - 压缩类型：建议 **合并所有 JSON**；
   - **配置为远程包**：勾选（这样产物进 `remote/game`；不勾则进 `assets/game`）。
   - 修改完点右上角绿色勾保存。
3. 同一个属性检查器面板拉到最下方，点 **构建 Bundle**。
4. 如果提示没有构建任务：点 **打开构建面板**，先创建一个 Web 手机端的构建任务；
   创建完成后再回到“构建 Bundle”面板。
5. 在“构建 Bundle”面板里：
   - Bundle 下拉选 `game`；
   - 发布路径选 `project://build`（或绝对路径）；
   - 在“发布配置”里勾选 Web 手机端；
   - 点 **构建**。
6. 产物位置：
   - 远程包配置：`build/<输出目录>/remote/game/`
   - 非远程包：`build/<输出目录>/assets/game/`
7. 发布到 CDN 目录：

   ```bash
   node tools/publish-bundle.js --build build/<输出目录> --out ../cdn/hotupdate
   ```

   脚本会自动在 `assets/game`、`remote/game`、`game` 里找 bundle，读取
   `config.<hash>.json` 的 hash，复制到 `cdn/hotupdate/game/` 并重写 `version.json`。

> 在 Creator 中单独构建 Bundle 后，可使用 `npm run hot:manifest -- --build build/<输出目录>` 生成清单。仓库的 `tools\build-hotupdate.bat` 会自动完成这一步。

## 4. 本地联调（CDN 与主包分开）

CDN 只负责暴露资源目录，不提供 Web 主包。主包用任意静态服务器单独起。

```bash
# 1. 起 CDN（仓库根目录，默认 8080，读取 cdn/hotupdate）
E:\workspace\TrendyToys\cdn\start.bat

# 2. 另起一个静态服务提供主包，例如 8081
#    任意静态服务器均可，根目录指向 client/build/web-mobile
```

| 用途 | 地址 |
|---|---|
| 版本文档 | `http://127.0.0.1:8080/trendytoys/version.json` |
| 远程 bundle | `http://127.0.0.1:8080/remote/game/...` |
| Web 主包 | `http://127.0.0.1:8081/`（示例） |

主包 origin 和 CDN origin 不同也没关系：CDN 已开启 CORS，客户端按
`settings.assets.server` 和 `hotUpdate.versionUrl` 的绝对地址去拉资源。

浏览器打开主包地址，控制台应出现：

```text
[HotUpdate] loadBundle game <hash>
[HotUpdate] 资源包已就绪 <hash>
```

## 5. 验证热更 / 回滚

- **热更**。改动 `assets/bundle/game` 下的 prefab 或音频，单独构建 `game` 后直接运行 `publish`。全量构建则重新运行 `prepare` 再发布。
  刷新页面后，主包不变，`version.json` 里的 hash 变化，客户端会按新 hash 拉资源。
- **回滚**：把 `cdn/hotupdate/version.json` 的 `game.version` 改回旧 hash
  （旧 hash 文件由 publish 保留），刷新页面即可。
- **失败回退**：把 `game.version` 改成不存在的值，客户端会预校验失败并回退到
  上一次成功版本。

## 上线注意

- 检查主包的 `src/settings*.json` 中 `engine.debug` 为 `false`，核对正式游戏网关和热更 CDN 的独立地址。
- CDN 对 `version.json` 设 `Cache-Control: no-store`；对 `game/**` 设长缓存 + CORS。
- Web 端没有代码热更：修改脚本必须重新部署主包（浏览器刷新后加载新主包）。
