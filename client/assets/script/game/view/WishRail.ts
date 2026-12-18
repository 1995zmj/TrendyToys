import { Button, EventTouch, instantiate, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { hex } from '../ui/UiKit';
import { WishAssets } from './WishAssets';

export interface RailSpec { limit: number; gap: number }
interface Card { image: string; color: string; code: string }
interface Avatar { targets: Sprite[]; frame?: SpriteFrame }

/** 角色和皮肤共用一行可翻页的头像。只创建一页节点，滑动或点击箭头都能跨页。 */
export class WishRail {
    private readonly slots: Node[] = [];
    private readonly center: number;
    private readonly step: number;
    private readonly arrows: Node[];
    private readonly select: (index: number) => void;
    private readonly assets: WishAssets;
    private readonly avatars = new Map<string, Avatar>();
    private selected = 0;
    private length = 0;
    private first = 0;
    private readonly alwaysArrows: boolean;

    constructor(template: Node, arrows: Node, spec: RailSpec, select: (index: number) => void, assets: WishAssets) {
        this.select = select;
        this.assets = assets;
        this.center = template.position.x;
        this.step = template.getComponent(UITransform)!.width + spec.gap;
        this.alwaysArrows = arrows !== template.parent; // 图鉴中皮肤名称两旁的切换箭头
        this.slots.push(template);
        for (let i = 1; i < spec.limit; i++) {
            const copy = instantiate(template);
            copy.name = template.name + i;
            template.parent!.addChild(copy);
            this.slots.push(copy);
        }
        this.slots.forEach((item, i) => {
            let dragged = false;
            item.on(Node.EventType.TOUCH_START, () => { dragged = false; });
            item.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
                if (dragged || this.length < 2) return;
                const start = e.getUIStartLocation(), at = e.getUILocation();
                const delta = at.x - start.x;
                if (Math.abs(delta) < Math.max(24, this.step * item.worldScale.x * .45, Math.abs(at.y - start.y))) return;
                dragged = true;
                this.advance(delta < 0 ? 1 : -1, true);
            });
            this.bind(item, () => { if (!dragged) this.select(this.first + i); });
        });
        this.arrows = ['prev', 'next'].map((key, i) => {
            const arrow = arrows.getChildByName(key)!;
            this.bind(arrow, () => this.advance(i ? 1 : -1));
            return arrow;
        });
    }

    private bind(node: Node, click: () => void): void {
        const button = node.addComponent(Button);
        button.transition = Button.Transition.NONE;
        node.on(Button.EventType.CLICK, click);
    }

    private advance(delta: number, swipe = false): void {
        if (!this.length) return;
        if ((swipe || !this.alwaysArrows) && this.length > this.slots.length) {
            const next = this.first + delta * this.slots.length;
            if (next >= 0 && next < this.length) this.select(next);
            else if (this.alwaysArrows) this.select(next < 0 ? this.length - 1 : 0);
        } else {
            this.select((this.selected + delta + this.length) % this.length);
        }
    }

    private async loadAvatar(file: string, avatar: Avatar): Promise<void> {
        let frame: SpriteFrame;
        try {
            frame = await this.assets.acquire(file, SpriteFrame);
        } catch (error) {
            if (this.avatars.get(file) === avatar) {
                this.avatars.delete(file);
                console.warn('[WishRail]', file, error);
            }
            return;
        }
        // 离开页面后同一路径可能又发起了新请求。
        if (this.avatars.get(file) !== avatar) {
            frame.decRef();
            return;
        }
        avatar.frame = frame;
        for (const target of avatar.targets) if (target.isValid) target.spriteFrame = frame;
    }

    clear(): void {
        for (const { targets, frame } of this.avatars.values()) {
            for (const target of targets) if (target.isValid) target.spriteFrame = null;
            targets.length = 0;
            frame?.decRef();
        }
        this.avatars.clear();
    }

    render(length: number, selected: number, card: (index: number) => Card): void {
        this.selected = selected;
        this.length = length;
        this.first = Math.floor(selected / this.slots.length) * this.slots.length;
        const visible = Math.min(length - this.first, this.slots.length);
        const accent = card(selected).color;
        this.arrows.forEach((arrow, i) => {
            arrow.active = this.alwaysArrows ? length > 1 : i ? this.first + visible < length : this.first > 0;
            arrow.getChildByName('symbol')!.getComponent(Label)!.color = hex(accent);
        });
        // 先重新分配所有可见槽位，再释放不再需要的图片。同一路径只持有一份引用。
        for (const avatar of this.avatars.values()) avatar.targets.length = 0;
        this.slots.forEach((item, slot) => {
            item.active = slot < visible;
            const sprite = (name: string) => item.getChildByName(name)!.getComponent(Sprite)!;
            const portrait = sprite('portrait');
            if (!item.active) {
                portrait.spriteFrame = null;
                return;
            }
            const index = this.first + slot, chosen = index === selected;
            const { image, color, code } = card(index);
            item.setPosition(this.center + (slot - (visible - 1) / 2) * this.step, item.position.y);
            let avatar = this.avatars.get(image);
            if (!avatar) {
                avatar = { targets: [] };
                this.avatars.set(image, avatar);
                void this.loadAvatar(image, avatar);
            }
            avatar.targets.push(portrait);
            portrait.spriteFrame = avatar.frame ?? null;
            portrait.color = hex(chosen ? '#ffffff' : '#c0cbe0');
            sprite('rim').color = hex(chosen ? color : '#476081');
            sprite('badge').color = hex(color);
            item.getChildByName('code')!.getComponent(Label)!.string = code;
            sprite('selected').node.active = chosen;
            sprite('selected').color = hex(color);
        });
        for (const [file, avatar] of this.avatars) {
            if (avatar.targets.length) continue;
            this.avatars.delete(file);
            avatar.frame?.decRef();
        }
    }
}
