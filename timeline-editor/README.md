# 场景时间轴

一个本地服务可以编辑海澄「破浪远航」和夜澜「白蔷誓约」。每套场景有独立的源工程和客户端资源。游戏读取导出的 JSON，关闭编辑器后也能播放。

## 打开编辑器

在 Windows 上双击 [启动场景时间轴.bat](启动场景时间轴.bat)，服务就绪后会用默认浏览器打开编辑器。再次双击时，如果默认端口上运行着本项目的服务，就会复用它并重新打开页面。如果其他程序占用了默认端口，脚本会自动选择空闲端口，实际地址会显示在终端里。

也可以在仓库根目录运行以下命令。

| 命令 | 用途 |
| --- | --- |
| `npm --prefix timeline-editor run open` | 启动服务并打开浏览器 |
| `npm --prefix timeline-editor start` | 只启动服务，默认入口为[破浪远航](http://127.0.0.1:7391/) |
| `npm --prefix timeline-editor run export` | 校验两个已保存的工程，再分别导出到客户端 |
| `npm --prefix timeline-editor run export -- --scene char000708` | 只导出「白蔷誓约」，换成 `char001004` 可单独导出「破浪远航」 |
| `npm --prefix timeline-editor test` | 运行采样、导出和服务测试 |

本地服务使用 Node.js 24，无需安装 npm 依赖。预览使用浏览器 WebGL、[角色素材](../client/assets/bundle/Char/)和本机 Cocos Creator 3.8.8 自带的 Spine 4.2 WebAssembly 运行库。无需启动 Creator。安装路径不在默认位置时可把环境变量 `COCOS_CREATOR` 设为包含 `CocosCreator.exe` 的目录。在启动服务的终端按 `Ctrl+C` 停止服务。

## 选择场景

启动后，用顶部下拉框切换场景，或通过下表的链接分别打开两个窗口。默认端口为 `7391`，如果终端显示其他端口，请在链接中替换端口号。切换前有未保存的修改时，可选择「保存并切换」「放弃更改」或「取消」。

| 场景与本地入口 | 源工程 | 客户端资源 |
| --- | --- | --- |
| [海澄 · 破浪远航](http://127.0.0.1:7391/?scene=char001004) | [char001004](scenes/char001004.timeline.json) | [运行时 JSON](../client/assets/bundle/Char/char001004/char001004.timeline.json) · [预制体](../client/assets/bundle/Char/char001004/cutscene_char001004.prefab) |
| [夜澜 · 白蔷誓约](http://127.0.0.1:7391/?scene=char000708) | [char000708](scenes/char000708.timeline.json) | [运行时 JSON](../client/assets/bundle/Char/char000708/char000708.timeline.json) · [预制体](../client/assets/bundle/Char/char000708/cutscene_char000708.prefab) |

两套场景均为 60 FPS，各自有横屏和竖屏镜头轨道。海澄的舰长和浮游炮分轨播放，第 212 帧切到发射动作，第 272 帧开始 4 秒循环。夜澜的动作、月夜背景、前景蔷薇、花瓣、月光、微光和转场柔光可分别调整。第 54、344、610 帧分别切入 `cut_A`、`cut_B` 和 `loop`，第 850 帧开始 8 秒循环。

「白蔷誓约」的两条镜头轨道分别按 1280 × 720 和 750 × 1334 取景。增大「取景宽度」可拉远镜头，最大为 9000 个骨骼单位。超宽屏向左右扩展，长竖屏在上方多显示背景。调整镜头后，建议重点查看第 218 到 304 帧的抬腿动作和第 344 到 609 帧的侧面动作。

## 编辑和导出

1. 在时间标尺上拖动播放头。空格播放或暂停，方向键逐帧定位。「循环起点」跳转到待机段开头。
2. 选择轨道，双击空白处或按 `K` 添加关键帧，拖动菱形改时间。拖动预览画面可调整当前方向的镜头。数值轨道由左侧关键帧决定过渡曲线。动作可按原速播放或适配区间时长，浮游炮和夜澜动作轨道还支持隐藏。
3. 按 `Ctrl+S` 保存当前场景的源工程。直接编辑 JSON 时也修改上表中的源工程。只保存时，客户端仍播放上次导出的版本。若其他窗口或工具已修改同一工程，旧窗口保存或导出会收到版本冲突提示。
4. 点击「导出到客户端」只导出当前场景。[导出脚本](export-runtime.cjs)校验已保存的工程，将播放数据写入对应皮肤目录，与预制体放在一起。校验失败时保留上次的可用文件。下次导出会覆盖对运行时 JSON 的手工改动。
5. 等待 Creator 刷新资源，在「图鉴」中选择对应角色和皮肤，点击「场景」预览。如果使用构建产物，重新构建后再测试。

[导出图鉴](../client/docs/皮肤祈愿与图鉴.md#用-excel-更新图鉴)时，[共用组装脚本](../client/tools/timeline-scene.js)通过 UUID 将运行时 JSON 绑定到预制体根节点的 `TimelinePlayer.timeline`。时间轴导出保留该资源的 `.meta`，只改关键帧时无需重新导表。

## 运行时接口

[timeline-runtime 插件](../client/extensions/timeline-runtime/README.md) 中的 [Timeline.ts](../client/extensions/timeline-runtime/assets/Timeline.ts) 是纯数据采样器，处理关键帧校验、区间插值、按帧定位与循环。[bridge.cjs](bridge.cjs) 将同一份采样器及场景配置提供给浏览器预览和导出服务。客户端不引用编辑器脚本。

[TimelinePlayer](../client/extensions/timeline-runtime/assets/TimelinePlayer.ts) 是挂在预制体根节点的自定义 Cocos 组件。将 JSON 资源绑定到 `timeline`，用 `bind(profile, render)` 指定轨道定义和渲染回调，再调用 `replay()` 从头播放。支持 `pause()`、`play()` 和 `seek(frame)`。跳帧保留当前播放或暂停状态，帧号从 0 开始。运行时以 `version` 和 `profile` 校验格式和场景。

| 场景 | 轨道、动作时长与取景 | 预制体布局 | 客户端渲染 |
| --- | --- | --- | --- |
| 破浪远航 | [FleetTimeline.ts](../client/assets/script/game/FleetTimeline.ts) | [fleet-scene.js](../client/tools/fleet-scene.js) | [FleetScene.ts](../client/assets/script/game/view/FleetScene.ts) |
| 白蔷誓约 | [RoseTimeline.ts](../client/assets/script/game/RoseTimeline.ts) | [rose-scene.js](../client/tools/rose-scene.js) | [RoseScene.ts](../client/assets/script/game/view/RoseScene.ts) |
