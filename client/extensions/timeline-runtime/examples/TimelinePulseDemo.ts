import { _decorator, Component } from 'cc';
import { TimelinePlayer } from 'db://timeline-runtime/index';
import type { TimelineProfile } from 'db://timeline-runtime/index';

const { ccclass, requireComponent } = _decorator;
const profile: TimelineProfile = {
    id: 'pulse',
    fps: 30,
    clips: {},
    clipSeconds: {},
    limits: { scale: [[0.1, 3]] },
};

/** 挂到任意可见节点，将 pulse.timeline.json 拖到 TimelinePlayer 的 timeline 属性。 */
@ccclass('TimelinePulseDemo')
@requireComponent(TimelinePlayer)
export class TimelinePulseDemo extends Component {
    private player?: TimelinePlayer;

    start(): void {
        const player = this.getComponent(TimelinePlayer)!;
        this.player = player;
        const { x, y, z } = this.node.scale;
        player.bind(profile, sample => {
            const [scale] = sample.values.scale;
            this.node.setScale(x * scale, y * scale, z);
        });
        player.replay();
    }

    protected onDestroy(): void {
        this.player?.unbind();
    }
}
