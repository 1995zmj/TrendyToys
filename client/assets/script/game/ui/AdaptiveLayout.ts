import { _decorator, Component, Label, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';

const { ccclass, property } = _decorator;

/** 竖屏直接使用 Prefab，横屏只覆盖设计稿中不同的排版字段。 */
interface LandscapeChange {
    path: string;
    pos?: [number, number];
    size?: [number, number];
    font?: [number, number];
    angle?: number;
    frame?: number;
    landscapeOnly?: boolean;
}

@ccclass('AdaptiveLayout')
export class AdaptiveLayout extends Component {
    @property([Node]) private targets: Node[] = [];
    @property([SpriteFrame]) private frames: SpriteFrame[] = [];
    @property private changesJson = '[]';

    private switches?: ((portrait: boolean) => void)[];
    private portrait = true;

    /** 初次适配时保存竖屏基准。同方向的安全区变化由页面处理，不重置交互状态。 */
    apply(portrait: boolean, positions: WeakMap<Node, Vec3>): void {
        if (!this.switches) {
            const changes: LandscapeChange[] = JSON.parse(this.changesJson);
            if (changes.length !== this.targets.length) throw new Error('布局节点引用数量异常');
            this.switches = changes.map((change, index) => {
                const node = this.targets[index];
                if (!node) throw new Error('布局节点已丢失 ' + change.path);
                if (change.landscapeOnly) return vertical => { node.active = !vertical; };

                // 引用由预制体提供，节点改名不影响旋屏。只保存实际需要切换的属性。
                const { pos, size, font, frame, angle } = change;
                const origin = pos ? node.position.clone() : undefined;
                if (origin) positions.set(node, origin);
                const transform = size && node.getComponent(UITransform)!;
                const label = font && node.getComponent(Label)!;
                const sprite = frame !== undefined && node.getComponent(Sprite)!;
                const width = transform?.width, height = transform?.height;
                const fontSize = label?.fontSize, lineHeight = label?.lineHeight;
                const rotation = node.angle;
                const image = sprite ? sprite.spriteFrame : null;
                if ((size && !transform) || (font && !label) || (frame !== undefined && (!sprite || !this.frames[frame]))) {
                    throw new Error('布局组件或贴图已丢失 ' + change.path);
                }
                return vertical => {
                    if (sprite) sprite.spriteFrame = vertical ? image : this.frames[frame!];
                    if (transform) transform.setContentSize(vertical ? width! : size![0], vertical ? height! : size![1]);
                    if (label) {
                        label.fontSize = vertical ? fontSize! : font![0];
                        label.lineHeight = vertical ? lineHeight! : font![1];
                    }
                    if (angle !== undefined) node.angle = vertical ? rotation : angle;
                    if (pos && origin) {
                        node.setPosition(vertical ? origin.x : pos[0], vertical ? origin.y : pos[1], origin.z);
                        positions.set(node, node.position.clone());
                    }
                };
            });
        }
        if (this.portrait === portrait) return;
        for (const update of this.switches) update(portrait);
        this.portrait = portrait;
    }
}
