import { Button, EventTouch, instantiate, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { hex } from '../ui/UiKit';

export interface RailSpec { limit: number; gap: number }
interface Card { image: SpriteFrame; color: string; code: string }

/** 角色和皮肤共用一行可翻页的头像。只创建一页节点，滑动或点击箭头都能跨页。 */
export class WishRail {
    private readonly slots: Node[] = [];
    private readonly center: number;
    private readonly step: number;
    private readonly arrows: Node[];
    private readonly select: (index: number) => void;
    private selected = 0;
    private length = 0;
    private first = 0;
    private readonly alwaysArrows: boolean;

    constructor(template: Node, arrows: Node, spec: RailSpec, select: (index: number) => void) {
        this.select = select;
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
        this.slots.forEach((item, slot) => {
            item.active = slot < visible;
            if (!item.active) return;
            const index = this.first + slot, chosen = index === selected;
            const { image, color, code } = card(index);
            item.setPosition(this.center + (slot - (visible - 1) / 2) * this.step, item.position.y);
            const sprite = (name: string) => item.getChildByName(name)!.getComponent(Sprite)!;
            const portrait = sprite('portrait');
            portrait.spriteFrame = image;
            portrait.color = hex(chosen ? '#ffffff' : '#c0cbe0');
            sprite('rim').color = hex(chosen ? color : '#476081');
            sprite('badge').color = hex(color);
            item.getChildByName('code')!.getComponent(Label)!.string = code;
            sprite('selected').node.active = chosen;
            sprite('selected').color = hex(color);
        });
    }
}
