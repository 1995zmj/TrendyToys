import { _decorator, BlockInputEvents, Button, Component, Node, sp, Sprite, SpriteFrame, UITransform } from 'cc';
import type { WishSkin } from '../WishState';
import { bindButton } from '../ui/GameButton';
import { componentAt, requireNode } from '../ui/ViewNodes';

const { ccclass } = _decorator;

/** 单个过场骨骼的循环特写。取景中心和可见高度均使用 Spine 局部坐标。 */
@ccclass('PortraitScene')
export class PortraitScene extends Component {
    private shot!: NonNullable<WishSkin['preview']>;

    open(close: () => void, shot: NonNullable<WishSkin['preview']>, data: sp.SkeletonData, background?: SpriteFrame): void {
        if (!data.getRuntimeData()?.findAnimation(shot.clip)) throw new Error('缺少过场动作 ' + shot.clip);
        this.shot = shot;
        if (background) componentAt(this.node, 'Background', Sprite).spriteFrame = background;
        const actor = componentAt(this.node, 'Actor', sp.Skeleton);
        actor.skeletonData = data;
        actor.setSkin('default');
        actor.setSlotsToSetupPose();
        actor.setAnimation(0, shot.clip, true);
        this.node.addComponent(BlockInputEvents);
        const controls = requireNode(this.node, 'Controls');
        bindButton(requireNode(controls, 'Back'), close, this, Button.Transition.NONE);
        bindButton(requireNode(this.node, 'Tap'), () => { controls.active = !controls.active; }, this, Button.Transition.NONE);
    }

    resize(w: number, h: number, x: number, y: number, safeW: number, safeH: number): void {
        this.node.setPosition(x, y);
        const size = (node: Node, width: number, height: number) =>
            node.getComponent(UITransform)!.setContentSize(width, height);
        size(this.node, w, h);
        size(requireNode(this.node, 'Tap'), w, h);
        size(requireNode(this.node, 'Base'), w + 2, h + 2);
        const bg = requireNode(this.node, 'Background');
        const { width, height } = bg.getComponent(Sprite)!.spriteFrame!.rect;
        const cover = Math.max(w / width, h / height) * this.shot.zoom;
        size(bg, width * cover, height * cover);

        const actor = requireNode(this.node, 'Actor');
        const scale = h / this.shot.height;
        actor.setScale(scale, scale, 1);
        actor.setPosition(-this.shot.cx * scale, -this.shot.cy * scale);

        const controls = requireNode(this.node, 'Controls');
        const margin = w < h ? 60 : 43;
        requireNode(controls, 'Back').setPosition(-x - safeW / 2 + 85, -y + safeH / 2 - margin);
        const shade = requireNode(controls, 'Shade');
        size(shade, 190, w);
        shade.setPosition(0, h / 2 - 95);
    }
}
