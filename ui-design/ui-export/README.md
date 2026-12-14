# 导出 Cocos Creator 3.8.8 界面

在[界面工坊](../README.md)保存布局，再双击 [导出到Cocos.bat](../导出到Cocos.bat)。命令行也可以从仓库根目录运行 `npm --prefix ui-design run export:cocos`。导出前会显示三个 Prefab 的完整目标路径。

新环境需要 Node.js 18 或以上版本。首次导出前运行 `npm --prefix ui-design/ui-export ci` 安装图片处理依赖。只运行设计器无需安装。导出器复用仓库内的 `client/tools/prefab-builder.js`。

## 设置目标目录

右键编辑 [导出到Cocos.bat](../导出到Cocos.bat)，修改等号右侧的值，不用加引号。保存为 UTF-8。双击和命令行都读取这里的设置。

```text
OUTPUT_DIR=../client/assets
HOTUPDATE_FOLDER=resources/ui/hotupdate
LOGIN_FOLDER=bundle/game/ui/login
HOME_FOLDER=bundle/game/ui/home
REUSE_IMAGES=true
EXPORT_MODE=MERGE
AUTO_BACKUP=true
```

`OUTPUT_DIR` 是公共根目录，支持绝对路径或相对 BAT 所在目录的路径。三个界面各自的目录可以使用相对公共根目录的多级路径或独立的绝对路径，不能相同或相互嵌套。

热更新要在下载游戏资源前显示，因此 `HOTUPDATE_FOLDER` 默认放在首包 `resources` 内。修改这个位置后需同步调整客户端 `UIConfig.ts` 的热更新路径。热更新复用登录插画，导出时压缩成 JPEG，只携带用到的图标。

例如下面的配置会把登录页写到 `D:/MyGame/assets/account/login/login.prefab`，大厅写到 `D:/MyGame/assets/bundle/game/ui/home/home.prefab`。每个 Prefab 旁边有独立的 `images/`。

```text
OUTPUT_DIR=D:/MyGame/assets
HOTUPDATE_FOLDER=resources/ui/hotupdate
LOGIN_FOLDER=account/login
HOME_FOLDER=D:/MyGame/assets/bundle/game/ui/home
```

**已有脚本绑定时，请先在 Creator 中移动原界面文件夹，再把对应路径改为移动后的位置。** 导出器只合并目标位置已保存的内容，不会迁移或删除旧文件。换目录不会改变资源 UUID，同一项目内请勿同时保留两份。

只查看路径而不写入文件，运行 `npm --prefix ui-design run export:cocos -- --paths`。

## 图片复用

`REUSE_IMAGES=true` 时，导出器比较图片文件的 SHA-256 和纹理、SpriteFrame 导入设置。相同的图只输出一份，其余设计节点引用同一 SpriteFrame。按页面 ID 和图片名排序选取保留的图片，控制台列出复用关系。热更新只在页内复用，避免首包依赖远程资源。跨页复用仅限同一父目录下且未单独设为 Bundle 的界面。

当前登录页和大厅共用 `home/images/icon-coin.png`。大厅的签到、任务、开包三个文字底图共用 `home/images/panel-dailyText.png`，各自的文字仍可独立修改。导出器只改设计节点的图片引用，保留现有文件和手动绑定。

如果需要单独拷贝某个界面，将 BAT 中的 `REUSE_IMAGES` 改为 `false` 并重新导出，再连同目录和 `.meta` 一起复制。未填写该设置的旧 BAT 也按独立导出处理。

## 增量更新和备份

1. 在 Creator 中保存并关闭正在编辑的 Prefab，将场景实例上需要保留到预制体的修改应用到 Prefab。保存界面工坊里的布局。
2. 确认 `EXPORT_MODE=MERGE`，双击导出。首次生成完整 Prefab。后续按 `fileId` 匹配对象，更新设计层级、位置、尺寸、显隐、图片、文字、字号和颜色。设计图层的 `id` 请保持稳定。
3. 重新打开 Prefab 检查。手动添加的子节点、脚本、Button、Layout、按钮事件和脚本属性会保留，指向节点和组件的内部引用随编号更新。手工修改的设计属性会按设计稿更新。

若删除的节点仍挂有手动组件、仍被当前 Prefab 引用，或遇到根标识不符、重复标识、嵌套预制体实例等情况，合并会停止，所有页面都不会写入。先恢复对应的设计 ID，或在 Creator 中迁移组件和绑定再导出。工具不扫描外部场景或其他资源里的引用，删除设计节点前请检查外部依赖。

`AUTO_BACKUP=true` 时，写入前会把将被修改的原文件按界面分组备份到 `ui-design/ui-export/dist/backups/时间戳-随机后缀/`，具体位置显示在终端。恢复时按同目录的 `destinations.json` 将备份文件复制回各自的原始路径。新增文件没有旧版本，恢复时需单独核对。首次导出及没有变化时不创建备份。

**仅在确实需要丢弃手动修改时使用 `EXPORT_MODE=REBUILD`。** 该模式会完整重建 Prefab，之后请改回 `MERGE`。两种模式均保留已有的兼容元数据，不清理多余的旧图片。

## 目录结构

下图省略了随资源生成的 `.meta` 文件。

```text
client/assets/
  resources/ui/hotupdate/
    hotupdate.prefab
    images/
      background.jpg
      icon-coin.png
      …
  bundle/game/ui/login/
    login.prefab
    images/
      background.png
      panel-wechat.png
      …
  bundle/game/ui/home/
    home.prefab
    images/
      background.png
      icon-coin.png
      icon-machine.png
      panel-enter.png
      …
```

等待 Creator 导入，双击对应的 Prefab 编辑图层，或把 Prefab 拖到 Canvas 下预览。根节点使用设计画布尺寸，默认 750 × 1334。

图层保留父子关系、位置和隐藏状态。文字可在 Label 上修改，背景、图标和带缝线的面板由 Sprite 引用。导出的 Prefab 不依赖场景、设计 JSON 或业务脚本。交互事件和屏幕适配需由使用方接入，字体与浏览器效果可能有差异。

## 保留的运行时预览

- 运行 `npm --prefix ui-design run export:cocos -- --preview` 将原有交互预览包单独导出到 `ui-design/ui-export/dist/preview/assets/`。将其内容合并到项目的 `assets/`，保留所有 `.meta`。打开 `scenes/island-preview.scene`，播放目标设为 **Current scene（当前场景）**。可模拟勾选和登录切页。
- 预览包使用 [preview-template](preview-template/) 中的场景、脚本和元数据，仅包含登录、大厅、公共图集和布局文件。完整界面请在界面工坊预览。
- 运行 `npm --prefix ui-design/ui-export test` 检查 Prefab、图片引用、重复导出和预览同步。
