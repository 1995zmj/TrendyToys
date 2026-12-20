import { _decorator, Button, Component, Node, UITransform } from 'cc';
import { TimelinePlayer } from 'db://timeline-runtime/index';
import { bindButton } from '../ui/GameButton';
import { requireNode } from '../ui/ViewNodes';

const { ccclass } = _decorator;

/** 图鉴分镜共用的播放器、重播按钮和安全区布局。子类在 bindScene 中绑定自己的轨道。 */
@ccclass('WishTimelineScene')
export class WishTimelineScene extends Component {
    protected player!: TimelinePlayer;
    protected w = 0;
    protected h = 0;

    protected bindScene(): void {
        throw new Error('未绑定图鉴时间轴 ' + this.node.name);
    }

    open(close: () => void): void {
        this.player = this.getComponent(TimelinePlayer)!;
        this.bindScene();
        const controls = requireNode(this.node, 'Controls');
        bindButton(requireNode(controls, 'Back'), close, this, Button.Transition.NONE);
        bindButton(requireNode(controls, 'Replay'), this.replay, this, Button.Transition.NONE);
        bindButton(requireNode(this.node, 'Tap'), () => { controls.active = !controls.active; }, this, Button.Transition.NONE);
        this.replay();
    }

    private replay(): void {
        this.player.replay();
    }

    resize(w: number, h: number, x: number, y: number, safeW: number, safeH: number): void {
        this.w = w;
        this.h = h;
        this.node.setPosition(x, y);
        const size = (node: Node, width: number, height: number) =>
            node.getComponent(UITransform)!.setContentSize(width, height);
        size(this.node, w, h);
        size(requireNode(this.node, 'Tap'), w, h);
        for (const name of ['Base', 'Flash']) size(requireNode(this.node, name), w + 56, h + 56);
        const controls = requireNode(this.node, 'Controls');
        const margin = w < h ? 60 : 43;
        requireNode(controls, 'Back').setPosition(-x - safeW / 2 + 85, -y + safeH / 2 - margin);
        requireNode(controls, 'Replay').setPosition(-x + safeW / 2 - 85, -y + safeH / 2 - margin);
        const shade = requireNode(controls, 'Shade');
        size(shade, 190, w);
        shade.setPosition(0, h / 2 - 95);
        this.player.seek(this.player.frame);
    }

}
