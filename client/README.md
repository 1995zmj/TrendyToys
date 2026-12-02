# TrendyToys Client

Cocos Creator 3.8.8 + TypeScript 的 2D 微信小游戏客户端。

当前阶段只做**本地可运行**，不连接服务端。

## 打开方式

1. 启动 Cocos Creator 3.8.8
2. 打开项目目录 `G:\TrendyToys\client`
3. 打开场景 `assets/scenes/main.scene`
4. 点击预览（浏览器）或构建微信小游戏

场景里已经放了一个 `Title` Label，用来确认场景和渲染链路正常。

## 目录结构

```
assets/
  scenes/
    main.scene          # 入口场景（Canvas + Camera + Title Label）
  scripts/
    core/
      EventBus.ts       # 事件总线
      Storage.ts        # 本地存储
      AssetManager.ts   # resources / AssetBundle 加载
      UIManager.ts      # UI 栈
    game/
      GameApp.ts        # 启动入口（挂到 Canvas）
      GameConfig.ts     # 客户端配置
      GameEvents.ts     # 事件名常量
    platform/
      Platform.ts       # Web / 微信平台差异封装
```

## GameApp 启动入口

`GameApp.ts` 已经挂在 `Canvas` 节点上。启动后控制台会输出：

```
[GameApp] booted, platform=web
```

如果之后更换场景，需要在编辑器中重新把 `GameApp` 挂到 Canvas：

1. 选中 `Canvas` 节点
2. 添加组件 → 自定义脚本 → `GameApp`
3. 保存场景

## 本地构建

```bash
# Web（浏览器预览）
"C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "G:\TrendyToys\client" \
  --build "platform=web-mobile;debug=true"

# 微信小游戏
"C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe" \
  --project "G:\TrendyToys\client" \
  --build "platform=wechatgame;debug=true"
```

构建产物：

- `build/web-mobile`
- `build/wechatgame`

微信小游戏导入：微信开发者工具 → 导入项目 → 选择 `client/build/wechatgame`。
`project.config.json` 里的 AppID 是占位值，导入时换成自己的小游戏 AppID 或测试号。

## 本地阶段约定

- 不请求服务端，`GameConfig.apiBaseUrl` 保持为空
- 微信环境下 `platform.login()` 只会拿到 `wx.login` 的 code，不换取 token
- 资源路径统一走 `resources` 或后续的 AssetBundle

## 下一步

- 微信登录：`wx.login` → 云函数 `wx-login` → `game_token`
- 首包拆分：登录/主界面/核心玩法分包
- 开放数据域：好友排行榜
- 接入 oops-framework 风格的资源与 UI 分层（按需借鉴，不整包依赖）
