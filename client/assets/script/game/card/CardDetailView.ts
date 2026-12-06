import {
    _decorator,
    BlockInputEvents,
    Component,
    Graphics,
    Node,
    Sprite,
    UIOpacity,
    UITransform,
    view,
} from 'cc';
import { Palette } from '../GameConfig';
import { RARITY_LABEL, ToyType } from '../ToyTypes';
import { animateValue, CandyButton, drawRounded, hex, makeLabel, makeNode, shade } from '../ui/UiKit';
import { cardFxAssets } from './CardFxAssets';
import { CardFx, createCardFx } from './CardFx';
import { raysFrame, ringFrame, starFrame } from './RuntimeTextures';

const { ccclass } = _decorator;

interface BurstParticle {
    node: Node;
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    maxLife: number;
}

interface RingEffect {
    node: Node;
    life: number;
    maxLife: number;
}

/**
 * 图鉴卡详情（运行时覆盖层，不新增 prefab）。
 *
 * 一张大卡 + 全息/星芒常驻，用于展示 P0 的 Hero 效果。
 */
@ccclass('CardDetailView')
export class CardDetailView extends Component {
    private _card: CardFx | null = null;
    private _halo: Node | null = null;
    private _haloBase = 60;
    private _cardBaseY = 0;
    private _time = 0;
    private _bursts: BurstParticle[] = [];
    private _rings: RingEffect[] = [];
    private _onClose: (() => void) | null = null;

    static open(parent: Node, type: ToyType, count: number, onClose?: () => void): CardDetailView {
        const visible = view.getVisibleSize();
        const node = makeNode('card-detail', parent, visible.width, visible.height);
        node.setSiblingIndex(parent.children.length - 1);
        const viewComp = node.addComponent(CardDetailView);
        viewComp._build(visible.width, visible.height, type, count, onClose);
        return viewComp;
    }

    private _build(
        w: number,
        h: number,
        type: ToyType,
        count: number,
        onClose?: () => void
    ): void {
        this._onClose = onClose ?? null;
        const tf = this.node.getComponent(UITransform);
        if (tf) {
            tf.setContentSize(w, h);
        }

        const dim = makeNode('dim', this.node, w, h);
        const dg = dim.addComponent(Graphics);
        dg.fillColor = hex(Palette.ink, 238);
        dg.rect(-w / 2, -h / 2, w, h);
        dg.fill();
        dim.addComponent(BlockInputEvents);

        const glow = makeNode('glow', this.node, w, h);
        const gg = glow.addComponent(Graphics);
        gg.fillColor = hex(Palette.mint, 34);
        gg.circle(0, 90, 280);
        gg.fill();
        gg.fillColor = hex(Palette.butter, 32);
        gg.circle(-130, -20, 190);
        gg.fill();
        gg.fillColor = hex(Palette.rose, 30);
        gg.circle(150, 190, 150);
        gg.fill();
        drawRounded(gg, -w / 2 + 90, -h / 2 + 90, w - 180, h - 180, 48, hex(Palette.paper, 12));

        makeLabel(this.node, type.name, 40, hex('#FFFFFF'), { x: 0, y: h / 2 - 92 });
        makeLabel(
            this.node,
            `${RARITY_LABEL[type.rarity]} · 已收集 ×${count}`,
            22,
            hex('#FFFFFF', 205),
            { x: 0, y: h / 2 - 140 },
            false
        );

        const cardY = h / 2 - 440;
        this._cardBaseY = cardY;

        const haloFrame = raysFrame();
        if (haloFrame) {
            const haloStyle: Record<string, [string, number]> = {
                common: ['#FFFFFF', 75],
                uncommon: ['#4ECDC4', 90],
                rare: ['#BFE9E6', 110],
                secret: ['#FFD166', 140],
            };
            const [haloColor, haloAlpha] = haloStyle[type.rarity];
            this._haloBase = haloAlpha;
            const halo = makeNode('halo', this.node, 500, 500);
            halo.setPosition(0, cardY, 0);
            const sprite = halo.addComponent(Sprite);
            sprite.spriteFrame = haloFrame;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = Sprite.Type.SIMPLE;
            sprite.color = hex(haloColor);
            halo.getComponent(UITransform)!.setContentSize(500, 500);
            halo.addComponent(UIOpacity).opacity = this._haloBase;
            const mat = cardFxAssets.createAdditiveMaterial();
            if (mat) {
                sprite.customMaterial = mat;
            }
            this._halo = halo;
        }

        let card: CardFx | null = null;
        try {
            card = createCardFx(this.node, {
                width: 300,
                height: 434,
                type,
                count,
                interactive: true,
                autoIdle: true,
                restFx: true,
                heroFx: true,
                mode: 'shader',
            });
            card.node.setPosition(0, cardY, 0);
            this._card = card;

            const opacity = card.node.addComponent(UIOpacity);
            opacity.opacity = 0;
            card.node.setScale(0.9, 0.9, 1);
            void animateValue(
                0.32,
                (ratio) => {
                    if (!card || !card.isValid) {
                        return;
                    }
                    const scale = 0.9 + ratio * 0.1;
                    card.node.setScale(scale, scale, 1);
                    opacity.opacity = Math.round(255 * ratio);
                },
                'backOut'
            );
        } catch (err) {
            console.error('[CardDetail] 大卡创建失败', err);
            makeLabel(this.node, '卡面加载失败', 24, hex('#FFFFFF', 200), { x: 0, y: cardY }, false);
        }

        if (this._card) {
            this._spawnBurst(cardY, type);
        }

        makeLabel(
            this.node,
            '按住卡面拖动 · 松手回弹',
            19,
            hex('#FFFFFF', 160),
            { x: 0, y: cardY - 300 },
            false
        );

        new CandyButton(this.node, { x: w / 2 - 76, y: h / 2 - 62 }, {
            width: 104,
            height: 46,
            radius: 16,
            baseColor: Palette.rose,
            depthColor: shade(Palette.rose, -0.22),
            label: '关闭',
            labelColor: Palette.ink,
            labelSize: 19,
            onClick: () => this._close(),
        });

        new CandyButton(this.node, { x: 0, y: -h / 2 + 112 }, {
            width: 220,
            height: 60,
            radius: 22,
            baseColor: Palette.mint,
            depthColor: Palette.mintDark,
            label: '返回图鉴',
            labelColor: Palette.ink,
            labelSize: 24,
            onClick: () => this._close(),
        });
    }

    private _spawnBurst(cardY: number, type: ToyType): void {
        const frame = starFrame();
        if (!frame) {
            return;
        }
        const root = makeNode('burst', this.node, 0, 0);
        const mat = cardFxAssets.createAdditiveMaterial();

        const ring = ringFrame();
        if (ring) {
            const ringNode = makeNode('burst-ring', root, 300, 300);
            ringNode.setPosition(0, cardY, 0);
            const sprite = ringNode.addComponent(Sprite);
            sprite.spriteFrame = ring;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = Sprite.Type.SIMPLE;
            sprite.color = hex(
                type.rarity === 'rare' || type.rarity === 'secret' ? Palette.butter : '#FFFFFF'
            );
            ringNode.getComponent(UITransform)!.setContentSize(300, 300);
            if (mat) {
                sprite.customMaterial = mat;
            }
            ringNode.addComponent(UIOpacity).opacity = 220;
            this._rings.push({ node: ringNode, life: 0, maxLife: 0.55 });
        }

        const colors = [Palette.butter, '#FFFFFF', Palette.mint, Palette.rose];
        for (let i = 0; i < 18; i++) {
            const angle = (Math.PI * 2 * i) / 18 + Math.random() * 0.25;
            const speed = 300 + Math.random() * 260;
            const size = 26 + Math.random() * 20;
            const node = makeNode(`burst-${i}`, root, size, size);
            node.setPosition(0, cardY, 0);
            const sprite = node.addComponent(Sprite);
            sprite.spriteFrame = frame;
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = Sprite.Type.SIMPLE;
            sprite.color = hex(colors[i % colors.length]);
            node.getComponent(UITransform)!.setContentSize(size, size);
            if (mat) {
                sprite.customMaterial = mat;
            }
            node.addComponent(UIOpacity).opacity = 255;
            this._bursts.push({
                node,
                x: 0,
                y: cardY,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                life: 0,
                maxLife: 0.8 + Math.random() * 0.4,
            });
        }
    }

    update(dt: number): void {
        this._time += dt;

        if (this._halo && this._halo.isValid) {
            this._halo.angle += dt * 9;
            const opacity = this._halo.getComponent(UIOpacity);
            if (opacity) {
                opacity.opacity = Math.round(this._haloBase + Math.sin(this._time * 1.6) * 20);
            }
        }

        if (this._card && this._card.isValid) {
            this._card.node.setPosition(0, this._cardBaseY + Math.sin(this._time * 1.3) * 5, 0);
        }

        for (let i = this._bursts.length - 1; i >= 0; i--) {
            const p = this._bursts[i];
            p.life += dt;
            if (!p.node.isValid || p.life >= p.maxLife) {
                if (p.node.isValid) {
                    p.node.destroy();
                }
                this._bursts.splice(i, 1);
                continue;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= Math.max(0, 1 - dt * 1.4);
            p.vy *= Math.max(0, 1 - dt * 1.4);
            p.node.setPosition(p.x, p.y, 0);
            const ratio = p.life / p.maxLife;
            const scale = 1.05 - ratio * 0.65;
            p.node.setScale(scale, scale, 1);
            const opacity = p.node.getComponent(UIOpacity);
            if (opacity) {
                opacity.opacity = Math.round(255 * (1 - ratio));
            }
        }

        for (let i = this._rings.length - 1; i >= 0; i--) {
            const ring = this._rings[i];
            ring.life += dt;
            if (!ring.node.isValid || ring.life >= ring.maxLife) {
                if (ring.node.isValid) {
                    ring.node.destroy();
                }
                this._rings.splice(i, 1);
                continue;
            }
            const ratio = ring.life / ring.maxLife;
            const scale = 0.5 + ratio * 2.1;
            ring.node.setScale(scale, scale, 1);
            const opacity = ring.node.getComponent(UIOpacity);
            if (opacity) {
                opacity.opacity = Math.round(220 * (1 - ratio));
            }
        }
    }

    private _close(): void {
        const callback = this._onClose;
        this._onClose = null;
        if (this.node.isValid) {
            this.node.destroy();
        }
        callback?.();
    }
}
