import { _decorator, BlockInputEvents, Button, Component, Node, sp, Sprite, SpriteFrame, UITransform } from 'cc';
import type { WishSkin } from '../WishState';

const { ccclass } = _decorator;

/** 单个过场骨骼的循环特写。取景中心和可见高度均使用 Spine 局部坐标。 */
@ccclass('PortraitScene')
export class PortraitScene extends Component {
    private shot!: NonNullable<WishSkin['preview']>;

    open(close: () => void, shot: NonNullable<WishSkin['preview']>, data: sp.SkeletonData, background?: SpriteFrame): void {
        if (!data.getRuntimeData()?.findAnimation(shot.clip)) throw new Error('缺少过场动作 ' + shot.clip);
        this.shot = shot;
        if (background) this.node.getChildByName('Background')!.getComponent(Sprite)!.spriteFrame = background;
        const actor = this.node.getChildByName('Actor')!.getComponent(sp.Skeleton)!;
        actor.skeletonData = data;
        actor.setSkin('default');
        actor.setSlotsToSetupPose();
        actor.setAnimation(0, shot.clip, true);
        this.node.addComponent(BlockInputEvents);
        const controls = this.node.getChildByName('Controls')!;
        const bind = (node: Node, action: () => void) => {
            node.addComponent(Button).transition = Button.Transition.NONE;
            node.on(Button.EventType.CLICK, action, this);
        };
        bind(controls.getChildByName('Back')!, close);
        bind(this.node.getChildByName('Tap')!, () => { controls.active = !controls.active; });
    }

    resize(w: number, h: number, x: number, y: number, safeW: number, safeH: number): void {
        this.node.setPosition(x, y);
        const size = (node: Node, width: number, height: number) =>
            node.getComponent(UITransform)!.setContentSize(width, height);
        size(this.node, w, h);
        size(this.node.getChildByName('Tap')!, w, h);
        size(this.node.getChildByName('Base')!, w + 2, h + 2);
        const bg = this.node.getChildByName('Background')!;
        const { width, height } = bg.getComponent(Sprite)!.spriteFrame!.rect;
        const cover = Math.max(w / width, h / height) * this.shot.zoom;
        size(bg, width * cover, height * cover);

        const actor = this.node.getChildByName('Actor')!;
        const scale = h / this.shot.height;
        actor.setScale(scale, scale, 1);
        actor.setPosition(-this.shot.cx * scale, -this.shot.cy * scale);

        const controls = this.node.getChildByName('Controls')!;
        const margin = w < h ? 60 : 43;
        controls.getChildByName('Back')!.setPosition(-x - safeW / 2 + 85, -y + safeH / 2 - margin);
        const shade = controls.getChildByName('Shade')!;
        size(shade, 190, w);
        shade.setPosition(0, h / 2 - 95);
    }
}
