import { _decorator, Button, Component, Label, Node, sys, UITransform, view } from 'cc';
import { drawRounded, hex, makeGraphics, makeLabel } from '../ui/UiKit';

const { ccclass } = _decorator;

/** 正式页面按安全区等比缩放，背景单独铺满屏幕。 */
@ccclass('IslandPage')
export class IslandPage extends Component {
    private notice: Label | null = null;

    protected onEnable(): void {
        this.fit();
        view.on('canvas-resize', this.fit, this);
    }

    protected onDisable(): void {
        view.off('canvas-resize', this.fit, this);
    }

    protected fit(): void {
        const { width, height } = view.getVisibleSize();
        const design = this.node.getComponent(UITransform)!;
        const safe = sys.getSafeAreaRect();
        const valid = safe.width > 0 && safe.height > 0 &&
            safe.xMax <= width + 1 && safe.yMax <= height + 1;
        const scale = Math.min((valid ? safe.width : width) / design.width,
            (valid ? safe.height : height) / design.height);
        if (scale <= 0) return;
        const x = valid ? safe.center.x - width / 2 : 0;
        const y = valid ? safe.center.y - height / 2 : 0;
        this.node.setPosition(x, y);
        this.node.setScale(scale, scale, 1);
        const background = this.part('Background');
        const art = background.getComponent(UITransform)!;
        const cover = Math.max(width / art.width, height / art.height) / scale;
        background.setScale(cover, cover, 1);
        background.setPosition(-x / scale, -y / scale);
    }

    // 游戏包不依赖 Oops 示例工程的 toast 预制体。
    protected message(text: string): void {
        if (!this.notice) {
            const box = makeGraphics('notice', this.node, 550, 80);
            drawRounded(box, -275, -40, 550, 80, 38, hex('#412f21', 230));
            this.notice = makeLabel(box.node, '', 30, hex('#fff8e9'));
            this.notice.overflow = Label.Overflow.SHRINK;
            this.notice.node.getComponent(UITransform)!.setContentSize(510, 66);
        }
        const box = this.notice.node.parent!;
        box.setSiblingIndex(this.node.children.length - 1);
        box.active = true;
        this.notice.string = text;
        this.unschedule(this.hideMessage);
        this.scheduleOnce(this.hideMessage, 2);
    }

    private hideMessage(): void {
        this.notice!.node.parent!.active = false;
    }

    protected part(path: string): Node {
        const child = this.node.getChildByPath(path);
        if (!child) throw new Error(`页面节点缺失 ${this.node.name}/${path}`);
        return child;
    }

    protected label(path: string): Label {
        const label = this.part(path).getComponent(Label);
        if (!label) throw new Error(`页面文字缺失 ${this.node.name}/${path}`);
        return label;
    }

    protected button(path: string, click: () => void): Button {
        const node = this.part(path);
        let button = node.getComponent(Button);
        if (!button) {
            button = node.addComponent(Button);
            button.transition = Button.Transition.SCALE;
            button.zoomScale = 0.95;
        }
        node.on(Button.EventType.CLICK, click, this);
        return button;
    }
}
