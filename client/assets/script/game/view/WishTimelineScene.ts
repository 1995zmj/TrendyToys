import { _decorator, Button, Component, Node, UITransform } from 'cc';
import { TimelinePlayer } from 'db://timeline-runtime/index';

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
        const controls = this.node.getChildByName('Controls')!;
        const bind = (node: Node, action: () => void) => {
            node.addComponent(Button).transition = Button.Transition.NONE;
            node.on(Button.EventType.CLICK, action, this);
        };
        bind(controls.getChildByName('Back')!, close);
        bind(controls.getChildByName('Replay')!, this.replay);
        bind(this.node.getChildByName('Tap')!, () => { controls.active = !controls.active; });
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
        size(this.node.getChildByName('Tap')!, w, h);
        for (const name of ['Base', 'Flash']) size(this.node.getChildByName(name)!, w + 56, h + 56);
        const controls = this.node.getChildByName('Controls')!;
        const margin = w < h ? 60 : 43;
        controls.getChildByName('Back')!.setPosition(-x - safeW / 2 + 85, -y + safeH / 2 - margin);
        controls.getChildByName('Replay')!.setPosition(-x + safeW / 2 - 85, -y + safeH / 2 - margin);
        const shade = controls.getChildByName('Shade')!;
        size(shade, 190, w);
        shade.setPosition(0, h / 2 - 95);
        this.player.seek(this.player.frame);
    }

}
