import { _decorator, BlockInputEvents, Component, Graphics, Label, Node, UITransform, view } from 'cc';
import { Palette } from '../GameConfig';
import { getToyType, RARITY_LABEL, TOY_TYPES } from '../ToyTypes';
import { CandyButton, hex, makeLabel, makeNode, shade } from '../ui/UiKit';
import { CardFx, CardFxMode, createCardFx } from './CardFx';

const { ccclass } = _decorator;

/**
 * P0 卡片实验室。
 *
 * 从游戏内 LAB 按钮 / 键盘 C 打开，用来在浏览器和真机上验证：
 * - UI 节点 3D 倾斜、Graphics/Label 子节点是否正常；
 * - 运行时纹理 + 自定义材质的扫光/星芒；
 * - 多张卡同时存在时的 draw call / 帧率。
 */
@ccclass('CardLabView')
export class CardLabView extends Component {
    private _cards: CardFx[] = [];
    private _big: CardFx | null = null;
    private _bigIndex = TOY_TYPES.length - 1;
    private _bigY = 0;
    private _bigLabel!: Label;
    private _cycling = false;
    private _mode: CardFxMode = 'shader';
    private _parallax = true;

    private _modeBtn!: CandyButton;
    private _parallaxBtn!: CandyButton;
    private _stats!: Label;
    private _acc = 0;
    private _fps = 60;
    private _onClose: (() => void) | null = null;

    static open(parent: Node, onClose?: () => void): CardLabView {
        const visible = view.getVisibleSize();
        const node = makeNode('card-lab', parent, visible.width, visible.height);
        node.setSiblingIndex(parent.children.length - 1);
        const lab = node.addComponent(CardLabView);
        lab._build(visible.width, visible.height, onClose);
        return lab;
    }

    private _build(w: number, h: number, onClose?: () => void): void {
        this._onClose = onClose ?? null;
        const tf = this.node.getComponent(UITransform);
        if (tf) {
            tf.setContentSize(w, h);
        }

        const dim = makeNode('dim', this.node, w, h);
        const dg = dim.addComponent(Graphics);
        dg.fillColor = hex(Palette.ink, 210);
        dg.rect(-w / 2, -h / 2, w, h);
        dg.fill();
        dim.addComponent(BlockInputEvents);

        makeLabel(this.node, '卡片实验室 · P0', 34, hex('#FFFFFF'), { x: 0, y: h / 2 - 72 });
        makeLabel(
            this.node,
            '按住拖动 · 轻点大卡切换下一款',
            20,
            hex('#FFFFFF', 175),
            { x: 0, y: h / 2 - 118 },
            false
        );

        const bigY = h / 2 - 380;
        const rowY = -h / 2 + 300;
        const buttonY = -h / 2 + 130;
        const statsY = -h / 2 + 72;

        this._bigY = bigY;
        this._bigIndex = TOY_TYPES.length - 1;
        this._big = this._addCard(280, 406, TOY_TYPES[this._bigIndex], 1, 0, bigY, true, () =>
            this._cycleBig()
        );
        this._bigLabel = makeLabel(this.node, '', 18, hex('#FFFFFF', 190), {
            x: 0,
            y: bigY - 230,
        }, false);
        this._updateBigLabel();

        const rowTypes = ['bear', 'dino', 'unicorn', 'secret'];
        const cw = 142;
        const ch = 206;
        const gap = 12;
        const startX = -((cw + gap) * 4 - gap) / 2 + cw / 2;
        for (let i = 0; i < rowTypes.length; i++) {
            this._addCard(cw, ch, getToyType(rowTypes[i]), i % 2 === 0 ? 1 : 0, startX + i * (cw + gap), rowY);
        }

        this._modeBtn = new CandyButton(this.node, { x: -190, y: buttonY }, {
            width: 170,
            height: 52,
            radius: 18,
            baseColor: Palette.mint,
            depthColor: Palette.mintDark,
            label: '模式: Shader',
            labelColor: Palette.ink,
            labelSize: 21,
            onClick: () => this._toggleMode(),
        });

        this._parallaxBtn = new CandyButton(this.node, { x: 0, y: buttonY }, {
            width: 150,
            height: 52,
            radius: 18,
            baseColor: Palette.sky,
            depthColor: shade(Palette.sky, -0.2),
            label: '视差: 开',
            labelColor: Palette.ink,
            labelSize: 21,
            onClick: () => this._toggleParallax(),
        });

        new CandyButton(this.node, { x: 190, y: buttonY }, {
            width: 150,
            height: 52,
            radius: 18,
            baseColor: Palette.butter,
            depthColor: shade(Palette.butter, -0.2),
            label: '重置',
            labelColor: Palette.ink,
            labelSize: 21,
            onClick: () => {
                for (const card of this._cards) {
                    card.resetTilt();
                }
            },
        });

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

        this._stats = makeLabel(this.node, '', 18, hex('#FFFFFF', 170), { x: 0, y: statsY }, false);
    }

    private _addCard(
        width: number,
        height: number,
        type: ReturnType<typeof getToyType>,
        count: number,
        x: number,
        y: number,
        heroFx = false,
        onTap?: () => void
    ): CardFx | null {
        try {
            const card = createCardFx(this.node, {
                width,
                height,
                type,
                count,
                interactive: true,
                autoIdle: true,
                mode: this._mode,
                heroFx,
                onTap,
            });
            card.node.setPosition(x, y, 0);
            card.setParallax(this._parallax);
            this._cards.push(card);
            return card;
        } catch (err) {
            console.error('[CardLab] 卡片创建失败', err);
            makeLabel(this.node, '卡片效果加载失败', 20, hex('#FFFFFF', 200), { x, y });
            return null;
        }
    }

    private _cycleBig(): void {
        if (this._cycling) {
            return;
        }
        this._cycling = true;
        // 等当前触摸事件结束再销毁旧卡，避免在事件回调里销毁自身。
        this.scheduleOnce(() => {
            this._cycling = false;
            if (!this.isValid) {
                return;
            }
            this._bigIndex = (this._bigIndex + 1) % TOY_TYPES.length;
            const old = this._big;
            if (old) {
                const index = this._cards.indexOf(old);
                if (index >= 0) {
                    this._cards.splice(index, 1);
                }
                if (old.node.isValid) {
                    old.node.destroy();
                }
            }
            this._big = this._addCard(
                280,
                406,
                TOY_TYPES[this._bigIndex],
                1,
                0,
                this._bigY,
                true,
                () => this._cycleBig()
            );
            this._updateBigLabel();
        }, 0.01);
    }

    private _updateBigLabel(): void {
        if (!this._bigLabel || !this._bigLabel.isValid) {
            return;
        }
        const type = TOY_TYPES[this._bigIndex];
        this._bigLabel.string = `${type.name} · ${RARITY_LABEL[type.rarity]} · 点大卡切换`;
    }

    private _toggleMode(): void {
        this._mode = this._mode === 'shader' ? 'simple' : 'shader';
        for (const card of this._cards) {
            card.setMode(this._mode);
        }
        this._modeBtn.setLabel(this._mode === 'shader' ? '模式: Shader' : '模式: 简单');
    }

    private _toggleParallax(): void {
        this._parallax = !this._parallax;
        for (const card of this._cards) {
            card.setParallax(this._parallax);
        }
        this._parallaxBtn.setLabel(this._parallax ? '视差: 开' : '视差: 关');
    }

    private _close(): void {
        const callback = this._onClose;
        this._onClose = null;
        if (this.node.isValid) {
            this.node.destroy();
        }
        callback?.();
    }

    update(dt: number): void {
        this._acc += dt;
        const instant = 1 / Math.max(dt, 0.0001);
        this._fps = this._fps * 0.9 + instant * 0.1;
        if (this._acc < 0.2) {
            return;
        }
        this._acc = 0;
        const tilt = this._big?.tilt;
        const yaw = tilt ? tilt.yawNorm.toFixed(2) : '0.00';
        const pitch = tilt ? tilt.pitchNorm.toFixed(2) : '0.00';
        this._stats.string =
            `FPS ${Math.round(this._fps)} · 倾斜 ${yaw}/${pitch} · 实际模式 ${this._big?.mode ?? '-'}`;
    }
}
