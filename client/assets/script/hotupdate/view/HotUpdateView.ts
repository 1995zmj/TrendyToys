import { _decorator, Component, Graphics, Label, Node, UITransform, view } from 'cc';
import { Palette } from '../../game/GameConfig';
import { PrefabButton } from '../../game/ui/PrefabButton';
import { drawRounded, hex, setLabelText } from '../../game/ui/UiKit';
import { HotUpdatePromptInfo, IHotUpdateView } from '../HotUpdateTypes';

const { ccclass } = _decorator;

/**
 * 热更新启动页（prefab: hotupdate/prefab/hotupdate，位于 resources 首包）。
 *
 * 静态节点由 prefab 提供：背景、标题、状态文字、进度条、重试按钮，
 * 以及发现新版本时的确认弹窗；进度填充、背景装饰与弹窗底板由代码绘制，
 * 管理器通过 IHotUpdateView 驱动。
 */
@ccclass('HotUpdateView')
export class HotUpdateView extends Component implements IHotUpdateView {
    private statusLabel: Label | null = null;
    private percentLabel: Label | null = null;
    private retryBtn: PrefabButton | null = null;
    private barBg: Node | null = null;
    private barFill: Node | null = null;

    private confirmLayer: Node | null = null;
    private panelBg: Node | null = null;
    private confirmTitle: Label | null = null;
    private confirmDesc: Label | null = null;
    private updateBtn: PrefabButton | null = null;

    private retryResolve: (() => void) | null = null;
    private confirmResolve: (() => void) | null = null;

    private W = 750;
    private H = 1334;
    private readonly barW = 460;
    private readonly barH = 18;
    private readonly panelW = 640;
    private readonly panelH = 460;

    async onAdded(): Promise<boolean> {
        const visible = view.getVisibleSize();
        this.W = Math.max(600, Math.round(visible.width));
        this.H = Math.max(1000, Math.round(visible.height));

        const tf = this.node.getComponent(UITransform);
        if (tf) {
            tf.setContentSize(this.W, this.H);
        }

        this.statusLabel = this._find('status')?.getComponent(Label) ?? null;
        this.percentLabel = this._find('percent')?.getComponent(Label) ?? null;
        this.barBg = this._find('barBg');
        this.barFill = this._find('barFill');
        this.retryBtn = this._find('retryBtn')?.getComponent(PrefabButton) ?? null;

        this.confirmLayer = this._find('confirmLayer');
        this.panelBg = this._find('panelBg');
        this.confirmTitle = this._find('confirmTitle')?.getComponent(Label) ?? null;
        this.confirmDesc = this._find('confirmDesc')?.getComponent(Label) ?? null;
        this.updateBtn = this._find('updateBtn')?.getComponent(PrefabButton) ?? null;

        this._drawBackground();
        this._drawBar();
        this._drawConfirmPanel();
        this._setupRetry();
        this._setupUpdate();
        this.setProgress(0, '正在检查更新…');
        return true;
    }

    setText(text: string): void {
        setLabelText(this.statusLabel, text);
    }

    setProgress(ratio: number, text?: string): void {
        const value = Math.max(0, Math.min(1, ratio));
        if (text) {
            setLabelText(this.statusLabel, text);
        }
        setLabelText(this.percentLabel, `${Math.round(value * 100)}%`);
        this._drawFill(value);
    }

    setRetry(text: string): void {
        setLabelText(this.statusLabel, text);
        setLabelText(this.percentLabel, '');
        this.retryBtn?.setVisible(true);
    }

    reset(): void {
        this.retryBtn?.setVisible(false);
        this.updateBtn?.setVisible(false);
        if (this.confirmLayer) {
            this.confirmLayer.active = false;
        }
        setLabelText(this.percentLabel, '0%');
        this._drawFill(0);
    }

    waitRetry(): Promise<void> {
        return new Promise<void>((resolve) => {
            this.retryResolve = resolve;
        });
    }

    confirmUpdate(info: HotUpdatePromptInfo): Promise<void> {
        this.retryBtn?.setVisible(false);
        setLabelText(this.confirmTitle, '发现新版本');
        setLabelText(this.confirmDesc, this._confirmText(info));
        this.updateBtn?.setVisible(true);
        if (this.confirmLayer) {
            this.confirmLayer.active = true;
        }
        return new Promise<void>((resolve) => {
            this.confirmResolve = resolve;
        });
    }

    private _onRetry(): void {
        const resolve = this.retryResolve;
        this.retryResolve = null;
        this.retryBtn?.setVisible(false);
        resolve?.();
    }

    private _onConfirm(): void {
        const resolve = this.confirmResolve;
        this.confirmResolve = null;
        this.updateBtn?.setVisible(false);
        if (this.confirmLayer) {
            this.confirmLayer.active = false;
        }
        setLabelText(this.statusLabel, '正在下载更新…');
        setLabelText(this.percentLabel, '0%');
        resolve?.();
    }

    private _confirmText(info: HotUpdatePromptInfo): string {
        const size = this._formatSize(info.size);
        return size
            ? `更新资源约 ${size}，点击按钮开始更新`
            : '发现新的游戏资源，点击按钮开始更新';
    }

    private _formatSize(bytes?: number): string {
        if (!bytes || bytes <= 0) {
            return '';
        }
        if (bytes >= 1024 * 1024) {
            return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
        }
        return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    }

    private _setupRetry(): void {
        if (!this.retryBtn) {
            return;
        }
        this.retryBtn.setVisible(false);
        this.retryBtn.setup({
            label: '重新加载',
            baseColor: Palette.coral,
            depthColor: Palette.coralDeep,
            labelColor: '#FFFFFF',
            onClick: () => this._onRetry(),
        });
    }

    private _setupUpdate(): void {
        if (!this.updateBtn) {
            return;
        }
        this.updateBtn.setVisible(false);
        this.updateBtn.setup({
            label: '立即更新',
            baseColor: Palette.coral,
            depthColor: Palette.coralDeep,
            labelColor: '#FFFFFF',
            onClick: () => this._onConfirm(),
        });
    }

    private _drawBackground(): void {
        const bg = this._find('bg');
        if (!bg) {
            return;
        }
        const g = bg.getComponent(Graphics) ?? bg.addComponent(Graphics);
        g.clear();
        g.fillColor = hex(Palette.cream);
        g.rect(-this.W / 2, -this.H / 2, this.W, this.H);
        g.fill();

        g.fillColor = hex(Palette.sky, 120);
        g.circle(-this.W * 0.42, this.H * 0.28, 120);
        g.fill();
        g.fillColor = hex(Palette.rose, 90);
        g.circle(this.W * 0.46, -this.H * 0.3, 150);
        g.fill();
        g.fillColor = hex(Palette.butter, 110);
        g.circle(this.W * 0.4, this.H * 0.38, 22);
        g.fill();
    }

    private _drawConfirmPanel(): void {
        if (!this.panelBg) {
            return;
        }
        const g = this.panelBg.getComponent(Graphics) ?? this.panelBg.addComponent(Graphics);
        g.clear();
        drawRounded(
            g,
            -this.panelW / 2,
            -this.panelH / 2,
            this.panelW,
            this.panelH,
            28,
            hex(Palette.paper),
            hex(Palette.ink, 70),
            4
        );
    }

    private _drawBar(): void {
        if (!this.barBg) {
            return;
        }
        const g = this.barBg.getComponent(Graphics) ?? this.barBg.addComponent(Graphics);
        g.clear();
        drawRounded(
            g,
            -this.barW / 2,
            -this.barH / 2,
            this.barW,
            this.barH,
            this.barH / 2,
            hex(Palette.paper),
            hex(Palette.ink, 60),
            2
        );

        if (this.barFill) {
            this.barFill.setPosition(-this.barW / 2, 0, 0);
        }
        this._drawFill(0);
    }

    private _drawFill(ratio: number): void {
        if (!this.barFill) {
            return;
        }
        const width = this.barW * ratio;
        const tf = this.barFill.getComponent(UITransform) ?? this.barFill.addComponent(UITransform);
        tf.setContentSize(width, this.barH);

        const g = this.barFill.getComponent(Graphics) ?? this.barFill.addComponent(Graphics);
        g.clear();
        if (width > 1) {
            drawRounded(g, 0, -this.barH / 2, width, this.barH, Math.min(this.barH / 2, width / 2), hex(Palette.coral));
        }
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
}
