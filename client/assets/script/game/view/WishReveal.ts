import { Button, instantiate, Material, Node, Prefab, Sprite, UIOpacity, UITransform, Vec4 } from 'cc';
import { playWishSound } from '../ui/GameAudio';
import { bindButton } from '../ui/GameButton';
import { hex } from '../ui/UiKit';
import { layouts } from '../ui/ViewLayout';

const riseSeconds = 1.85;
const bloomSeconds = 0.89;

/** 一次抽取只驱动一条时间轴。零秒对应星门打开，揭晓后的光效可以和立绘同时播放。 */
export class WishReveal {
    private readonly root: Node;
    private readonly hit: Node;
    private readonly hint: Node;
    private readonly material: Material;
    private readonly clock = new Vec4(1, 1, 0, 1);
    private readonly prize = new Vec4(1, 1, 1, 0.003);
    private readonly panels: { opacity: UIOpacity; reward: Node }[];
    private stopSound?: () => void;
    private waiting = false;

    constructor(stage: Node, prefab: Prefab, private readonly reveal: () => void) {
        this.root = instantiate(prefab);
        try {
            stage.addChild(this.root);
            // Sprite 启用后才会绑定共享材质。只写当前实例，销毁时由 Sprite 自动回收。
            const image = this.root.getComponent(Sprite);
            const material = image?.customMaterial && image.getMaterialInstance(0);
            if (!material) throw new Error('WishGate 缺少自定义材质');
            this.material = material;
            this.hit = this.root.getChildByName('Skip')!;
            this.hint = this.hit.getChildByName('hint')!;
            bindButton(this.hit, () => this.skip(), this, Button.Transition.NONE);
            this.panels = layouts.map(name => {
                const panel = stage.getChildByPath(name + '/Results')!;
                return {
                    opacity: panel.getComponent(UIOpacity) ?? panel.addComponent(UIOpacity),
                    reward: panel.getChildByName('reward')!,
                };
            });
        } catch (error) {
            this.root.destroy();
            throw error;
        }
    }

    get pending(): boolean { return this.waiting; }

    play(count: 1 | 10, color: string): void {
        const tint = hex(color);
        this.prize.set(tint.r / 255, tint.g / 255, tint.b / 255, this.prize.w);
        this.clock.z = -riseSeconds;
        this.clock.w = count;
        this.root.active = this.hit.active = this.hint.active = true;
        this.waiting = true;
        this.stopSound = playWishSound('wish-rise');
    }

    resize(w: number, h: number, x: number, y: number, safeW: number, safeH: number): void {
        if (!this.root.active) return;
        const side = Math.min(w, h);
        this.clock.x = w / side;
        this.clock.y = h / side;
        this.prize.w = 2 / side;
        this.material.setProperty('prize', this.prize);
        this.root.setPosition(x, y);
        this.root.getComponent(UITransform)!.setContentSize(w, h);
        this.hit.getComponent(UITransform)!.setContentSize(w, h);
        this.hint.setPosition(safeW / 2 - x - 93, safeH / 2 - y - 64);
        this.paint();
    }

    update(dt: number): void {
        if (!this.root.active) return;
        this.clock.z += dt;
        if (this.waiting && this.clock.z >= 0) {
            this.waiting = false;
            this.stopSound?.();
            this.stopSound = playWishSound('wish-bloom');
            this.reveal();
        }
        if (this.clock.z >= bloomSeconds) this.finish();
        else this.paint();
    }

    private skip(): void {
        if (this.clock.z < -riseSeconds + 0.18) return;
        this.clock.z = bloomSeconds;
        this.update(0);
    }

    private paint(): void {
        this.material.setProperty('clock', this.clock);
        this.hint.active = this.waiting;
        if (this.waiting) return;
        // 揭晓时先看角色动作，再让名称、数量和操作按钮从光里浮现。
        const progress = Math.min(1, Math.max(0, (this.clock.z - 0.16) / 0.43));
        this.hit.active = progress < 0.65;
        const ease = 1 - Math.pow(1 - progress, 3);
        for (const { opacity, reward } of this.panels) {
            opacity.opacity = Math.round(255 * ease);
            const scale = 0.84 + 0.16 * ease + 0.035 * Math.sin(progress * Math.PI);
            reward.setScale(scale, scale, 1);
        }
    }

    private finish(): void {
        this.waiting = false;
        this.root.active = false;
        for (const { opacity, reward } of this.panels) {
            opacity.opacity = 255;
            reward.setScale(1, 1, 1);
        }
    }

    cancel(): void {
        this.stopSound?.();
        this.stopSound = undefined;
        if (this.root.active) this.finish();
    }

    dispose(): void {
        this.stopSound?.();
    }
}
