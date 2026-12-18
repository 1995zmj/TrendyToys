# Timeline Runtime

Cocos Creator 3.8 项目扩展。游戏通过自定义 `TimelinePlayer` 组件播放 JSON 关键帧，支持数值插值、动作切换、任意帧定位和区间循环。基础播放只依赖 Cocos，Spine 同步按需使用。已在 Creator 3.8.8 验证。

## 安装

1. 把整个 `timeline-runtime` 文件夹放进目标工程的 `extensions/`。使用发布 ZIP 时直接解压到 `extensions/`，检查目录为 `extensions/timeline-runtime/package.json`。升级时保留插件随附的所有 `.meta` 文件，确保工程中只安装一份。
2. 重新打开工程，在「扩展 → 扩展管理器 → 项目」确认 `timeline-runtime` 已启用。资源管理器中会出现同名资源库。脚本统一从 `db://timeline-runtime/index` 导入。
3. 复制 [examples](examples/) 里的 `TimelinePulseDemo.ts` 和 `pulse.timeline.json` 到工程的 `assets/` 下。给一个可见节点添加 `TimelinePulseDemo`，它会同时添加 `TimelinePlayer`。把 JSON 拖到播放器的 `timeline` 属性。预览时节点会在两秒内从原尺寸放大到 1.2 倍并恢复，循环播放。

安装只需要插件文件夹。示例、源工程编辑器、Node.js 和其他游戏框架均不是运行时依赖。

## 接入自定义场景

```ts
import { TimelinePlayer } from 'db://timeline-runtime/index';
import type { TimelineProfile } from 'db://timeline-runtime/index';

const profile: TimelineProfile = {
    id: 'pulse', fps: 30,
    limits: { scale: [[0.1, 3]] },
    clips: {}, clipSeconds: {},
};

function startPulse(player: TimelinePlayer) {
    player.bind(profile, sample => {
        const [scale] = sample.values.scale;
        player.node.setScale(scale, scale, 1);
    });
    player.replay();
}
```

| API | 行为 |
| --- | --- |
| `bind(profile, render)` | 读取属性检查器所绑定的 JsonAsset，校验后停在第 0 帧，返回数据 |
| `bindData(data, profile, render)` | 使用动态加载或生成的 TimelineAsset，无需给组件指定 JSON |
| `replay()` | 立即渲染第 0 帧并开始播放 |
| `pause()` / `play()` | 暂停或从当前位置继续 |
| `seek(frame)` | 立即采样，可使用小数帧，保留当前播放状态 |
| `frame` / `isPlaying` | 当前帧和播放状态 |
| `unbind()` | 暂停、重置帧号，释放上一次的回调和数据绑定，保留属性检查器的资源引用 |

绑定时不执行渲染。用 `seek(0)` 显示静止首帧，或用 `replay()` 开始播放。校验失败时保留原绑定。自定义渲染回调负责把 `sample.values` 和 `sample.poses` 应用到节点。组件销毁时自动解绑。

## 数据约定

[示例 JSON](examples/pulse.timeline.json) 使用格式版本 1，插件的发行版本独立管理。

- `profile` 对应场景配置的 `id`，`fps` 与配置一致。`duration` 为总帧数。帧号从 0 开始，播放到 `duration` 时回到 `loopStart`，保留超出的时间。
- `tracks` 的键与 `limits` 和 `clips` 中的轨道名称一一对应。每轨需要第 0 帧，帧号是严格递增且小于 `duration` 的整数。
- 数值轨道的 `limits` 按通道指定最小值、最大值。`values` 按相同顺序存储。区间左端的 `ease` 可选 `linear`、`smooth`、`in`、`out`、`hold`。循环段最后一个关键帧晚于循环起点时，曲线回接到循环起点的值。保持型关键帧保留到下一次切换。
- 动作轨道的 `clips` 列出允许的动作，`clipSeconds` 指定各动作原始时长。关键帧用 `clip` 选择动作，默认原速播放并保持末帧。`fit: true` 将整个动作拉伸到当前区间。允许空字符串时，空动作输出 `null`。
- 需要手动采样时可直接使用 `validateAsset(data, profile)` 和 `sampleTimeline(data, profile, frame)`。

## 可选的 Spine 同步

为目标工程启用对应的 Spine 模块，使用实时模式的骨骼组件。在配置中加入例如 `clips: { actor: ['', 'idle'] }` 和 `clipSeconds: { idle: 2 }`，在 JSON 的 `tracks` 下加入 `"actor": [{ "frame": 0, "clip": "idle", "fit": true }]`。在渲染回调中调用 `applySpinePose(skeleton, sample.poses.actor)`。

该函数独占骨骼的动画状态，切换动作时清空原队列，在轨道 0 应用绝对时间，并暂停骨骼的自动推进。空动作会隐藏骨骼节点。把骨骼放在播放器的子节点上，可以避免隐藏骨骼时同时停掉播放器。把控制权交还其他系统时，由调用方恢复节点可见性和骨骼的 `paused` 状态。
