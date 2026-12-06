import { _decorator, Component, Graphics, Label, Node, UIOpacity, UITransform, view } from 'cc';
import { oops } from '../../../../extensions/oops-plugin-framework/assets/core/Oops';
import { CardDetailView } from '../card/CardDetailView';
import { createCardFx } from '../card/CardFx';
import { GameConfig, Palette } from '../GameConfig';
import { createToyNode, RARITY_COLOR, RARITY_LABEL, TOY_TYPES, ToyType } from '../ToyTypes';
import { PrefabButton } from '../ui/PrefabButton';
import { delay, drawRounded, fade, hex, makeLabel, makeNode, shade } from '../ui/UiKit';
import { PanelContext } from './PanelContext';

const { ccclass } = _decorator;

/** 潮玩图鉴窗口（prefab: gui/prefab/collection） */
@ccclass('CollectionView')
export class CollectionView extends Component {
    private ctx!: PanelContext;
    private grid!: Node;
    private panelNode!: Node;
    private progress!: Node;
    private startBtn!: PrefabButton;
    private tip!: Label;
    private startBtnNode!: Node;

    async onAdded(data: PanelContext): Promise<boolean> {
        this.ctx = data;
        this._fitRoot();

        this.grid = this._find('grid')!;
        this.panelNode = this._find('panel')!;
        this.progress = this._find('progress')!;
        this.tip = this._find('tip')!.getComponent(Label)!;
        this.startBtnNode = this._find('startBtn')!;
        this.startBtn = this.startBtnNode.getComponent(PrefabButton)!;

        this._bindLabels();
        this._buildCells();
        this._drawProgress();
        this._setupButtons();
        return true;
    }

    private _find(name: string, root: Node = this.node): Node | null {
        if (root.name === name) {
            return root;
        }
        for (const child of root.children) {
            const found = this._find(name, child);
            if (found) {
                return found;
            }
        }
        return null;
    }

    private _bindLabels(): void {
        const state = this.ctx.state;
        const subtitle = this._find('subtitle')!.getComponent(Label)!;
        subtitle.string = `第 ${state.albumRound} 轮 · 已收集 ${state.uniqueCount}/${state.toyTotal}`;

        const hint = this._find('hint')!.getComponent(Label)!;
        hint.string = state.isAlbumComplete
            ? '图鉴已集齐，可以开启新一轮'
            : `集齐 8 款奖励 ${GameConfig.setCompleteBonus} 金币`;

        const account = this._find('account')!.getComponent(Label)!;
        account.string = `账号：${this.ctx.session ? this.ctx.session.displayName : ''}`;

        this.tip.node.active = !state.isAlbumComplete;
        this.startBtnNode.active = state.isAlbumComplete;
    }

    private _buildCells(): void {
        const cellW = 142;
        const cellH = 206;
        const gapX = 16;
        const startX = -((cellW + gapX) * 4 - gapX) / 2 + cellW / 2;
        const rowY = [126, -92];
        for (let i = 0; i < TOY_TYPES.length; i++) {
            const type = TOY_TYPES[i];
            const count = this.ctx.state.countOf(type.id);
            const x = startX + (i % 4) * (cellW + gapX);
            const y = rowY[Math.floor(i / 4)];
            this._buildCell(type, count, x, y, cellW, cellH);
        }
    }

    private _buildCell(type: ToyType, count: number, x: number, y: number, w: number, h: number): void {
        // 只有稀有度高的卡在静止时保留全息，其余卡触摸时才亮起。
        const restFx = type.rarity === 'rare' || type.rarity === 'secret';
        try {
            const card = createCardFx(this.grid, {
                width: w,
                height: h,
                type,
                count,
                interactive: true,
                autoIdle: true,
                restFx,
                onTap: () => this._openDetail(type, count),
            });
            card.node.setPosition(x, y, 0);
        } catch (err) {
            // 小游戏端特效初始化失败时，图鉴仍要能打开：退回原来的静态卡。
            console.warn('[CollectionView] CardFx 初始化失败，使用静态卡降级', err);
            this._buildFallbackCell(type, count, x, y, w, h);
        }
    }

    private _buildFallbackCell(type: ToyType, count: number, x: number, y: number, w: number, h: number): void {
        const card = makeNode(`cell-${type.id}`, this.grid, w, h);
        card.setPosition(x, y, 0);
        const g = card.addComponent(Graphics);
        drawRounded(
            g,
            -w / 2,
            -h / 2,
            w,
            h,
            20,
            hex(count > 0 ? '#FFFFFF' : '#F2EADB'),
            hex(Palette.ink, count > 0 ? 255 : 90),
            3
        );

        const icon = createToyNode(type, card, 0.86);
        icon.setPosition(0, 30, 0);
        if (count <= 0) {
            icon.addComponent(UIOpacity).opacity = 44;
            makeLabel(card, '?', 58, hex(Palette.ink, 120), { x: 0, y: 34 });
        }

        const tag = makeNode('tag', card, 64, 24);
        tag.setPosition(-w / 2 + 38, h / 2 - 22, 0);
        const tg = tag.addComponent(Graphics);
        drawRounded(tg, -32, -12, 64, 24, 12, hex(RARITY_COLOR[type.rarity]), undefined, 0);
        makeLabel(tag, RARITY_LABEL[type.rarity], 15, hex(Palette.ink), { x: 0, y: 1 }, false);

        makeLabel(card, type.name, 21, hex(Palette.ink), { x: 0, y: -60 });
        makeLabel(
            card,
            count > 0 ? `已收集 ×${count}` : '未收集',
            17,
            hex(count > 0 ? Palette.mintDark : Palette.muted),
            { x: 0, y: -86 },
            false
        );
    }

    private _openDetail(type: ToyType, count: number): void {
        if (count <= 0) {
            this.ctx.playSfx('click');
            this._showLocalToast('先抓到它，才能查看卡面详情');
            return;
        }
        this.ctx.playSfx('click');
        // 详情打开时隐藏图鉴面板：视觉上被暗色遮罩盖住，同时省掉约 60 个 draw call。
        this.panelNode.active = false;
        CardDetailView.open(this.node, type, count, () => {
            if (this.panelNode && this.panelNode.isValid) {
                this.panelNode.active = true;
            }
        });
    }

    /** 图鉴弹窗高于游戏层，游戏内的 toast 会被盖住，这里用面板内的临时提示。 */
    private _showLocalToast(text: string): void {
        const tf = this.node.getComponent(UITransform);
        const h = tf ? tf.height : 1334;
        const node = makeNode('tip-toast', this.node, 520, 64);
        node.setPosition(0, -h / 2 + 120, 0);
        const g = node.addComponent(Graphics);
        drawRounded(g, -260, -32, 520, 64, 30, hex(Palette.ink, 228), hex('#FFFFFF', 36), 2);
        makeLabel(node, text, 22, hex('#FFFFFF'), { x: 0, y: 1 }, false);
        node.addComponent(UIOpacity).opacity = 0;
        void (async () => {
            if (!node.isValid) {
                return;
            }
            await fade(node, 255, 0.12);
            await delay(1.1);
            if (!node.isValid) {
                return;
            }
            await fade(node, 0, 0.3);
            if (node.isValid) {
                node.destroy();
            }
        })();
    }

    private _drawProgress(): void {
        const ratio = this.ctx.state.uniqueCount / this.ctx.state.toyTotal;
        const bg = this.progress.getComponent(Graphics) ?? this.progress.addComponent(Graphics);
        bg.clear();
        drawRounded(bg, -250, -11, 500, 22, 11, hex('#E9DFC9'), hex(Palette.ink, 150), 2);
        if (ratio > 0) {
            const fillW = Math.max(22, 496 * ratio);
            drawRounded(bg, -248, -9, fillW, 18, 9, hex(Palette.mint), undefined, 0);
        }
    }

    private _setupButtons(): void {
        this.startBtn.setup({
            label: '开启新图鉴',
            baseColor: Palette.mint,
            depthColor: Palette.mintDark,
            labelColor: Palette.ink,
            labelSize: 32,
            onClick: () => this._startNewAlbum(),
        });

        const switchBtn = this._find('switchBtn')!.getComponent(PrefabButton)!;
        switchBtn.setup({
            label: '切换账号',
            baseColor: Palette.rose,
            depthColor: shade(Palette.rose, -0.2),
            labelSize: 20,
            radius: 18,
            onClick: () => this._switchAccount(),
        });

        const closeBtn = this._find('closeBtn')!.getComponent(PrefabButton)!;
        closeBtn.setup({
            icon: 'close',
            baseColor: Palette.rose,
            depthColor: shade(Palette.rose, -0.2),
            radius: 31,
            onClick: () => this._close(),
        });
    }

    private _startNewAlbum(): void {
        this.ctx.state.startNewAlbum();
        this.ctx.playSfx('win');
        this.ctx.refreshHud();
        this._close();
        this.ctx.toast(`第 ${this.ctx.state.albumRound} 轮图鉴开启！`, 1.8, Palette.mint);
    }

    private _switchAccount(): void {
        this._close();
        this.ctx.switchAccount?.();
    }

    private _close(): void {
        if (this.node.isValid) {
            oops.gui.removeByNode(this.node);
        }
    }

    private _fitRoot(): void {
        const visible = view.getVisibleSize();
        const tf = this.node.getComponent(UITransform);
        if (tf) {
            tf.setContentSize(visible.width, visible.height);
        }
    }
}
