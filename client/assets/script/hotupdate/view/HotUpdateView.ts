import { _decorator, Button } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import UIButton from 'db://oops-framework/libs/gui/button/UIButton';
import { HotUpdateBinding } from '../../game/bindings/HotUpdateBinding';
import { BaseView } from '../../game/ui/BaseView';
import { prepareButton } from '../../game/ui/GameButton';
import { fitPage, originalPosition } from '../../game/ui/ViewLayout';
import type { HotUpdatePromptInfo, IHotUpdateView } from '../HotUpdateTypes';

const { ccclass } = _decorator;

/** 首包热更页。旋屏只调整布局，下载和按钮等待状态始终由同一组控件展示。 */
@ccclass('HotUpdateView')
export class HotUpdateView extends BaseView implements IHotUpdateView {
    private ui!: HotUpdateBinding;
    private stopWaiting?: () => void;
    private elapsed = 0;
    private target: number | null = null;
    private displayed = 0;

    onAdded(): boolean {
        if (!this.ui) {
            const ui = this.ui = this.requireBinding(HotUpdateBinding);
            prepareButton(ui.updateBtn, UIButton);
            prepareButton(ui.retryBtn, UIButton);
            ui.version.string = 'Ver. ' + oops.config.game.version;
            this.reset();
        }
        return true;
    }

    protected onDestroy(): void {
        this.stopWaiting?.();
        super.onDestroy();
    }

    protected fit(): void {
        // Oops 动态挂载 View 时 onEnable 可能早于 onAdded。
        const page = this.ui;
        if (!page) return;
        const layout = fitPage(this.node, page);
        if (!layout) return;
        const { portrait, design, dx, dy, fill } = layout;
        fill(page.shade);
        page.promptShade.active = !portrait && !page.download.active;
        if (page.promptShade.active) fill(page.promptShade);
        for (const node of [page.version.node, page.brand, page.download, page.confirm, page.retry]) {
            const { x, y } = originalPosition(node);
            if (node === page.version.node) node.setPosition(x - dx, y + dy);
            else if (node === page.download) node.setPosition(x, y - dy);
            else if (portrait) node.setPosition(x, y + (node === page.brand ? dy : -dy));
            else node.setPosition(x * (1 + 2 * dx / design.width), y);
        }
        this.paintProgress();
    }

    protected update(dt: number): void {
        this.elapsed += dt;
        const page = this.ui;
        if (!page) return;
        const pulse = Math.sin(this.elapsed * 2.2);
        const scale = 1 + 0.16 * pulse;
        page.glow.setScale(scale, scale, 1);
        if (!page.download.active) return;
        page.pin.setScale(1 + 0.09 * pulse, 1 + 0.09 * pulse, 1);
        if (this.target !== null) {
            const gap = this.target - this.displayed;
            if (gap <= 0) return;
            this.displayed = gap < 0.001 ? this.target : this.displayed + gap * (1 - Math.exp(-12 * dt));
        }
        this.paintProgress();
    }

    private paintProgress(): void {
        const { track, fill, pin, percent } = this.ui;
        // 等待版本响应或分包时只有星光往返，避免把未知进度显示成 0%。
        const pending = this.target === null;
        const fraction = pending ? 0.5 - 0.5 * Math.cos(this.elapsed * 1.8) : this.displayed;
        pin.setPosition((fraction - 0.5) * track.width, pin.position.y);
        percent.node.active = !pending;
        fill.active = !pending && fraction > 0;
        if (pending) return;
        fill.setScale(fraction, 1, 1);
        fill.setPosition((fraction - 1) * track.width / 2, fill.position.y);
        const number = fraction === 1 ? 100 : Math.min(99, Math.round(fraction * 100));
        if (percent.string !== number + '%') percent.string = number + '%';
    }

    private show(card: 'download' | 'confirm' | 'retry'): void {
        this.ui.download.active = card === 'download';
        this.ui.confirm.active = card === 'confirm';
        this.ui.retry.active = card === 'retry';
        this.fit();
    }

    reset(): void {
        this.stopWaiting?.();
        this.setText('正在检查更新…');
    }

    setText(text: string, hint = ''): void {
        this.target = null;
        this.displayed = 0;
        this.ui.status.string = text;
        this.ui.hint.string = hint;
        this.show('download');
    }

    setProgress(ratio: number, text?: string): void {
        this.target = Math.max(this.target ?? 0, Math.min(1, ratio || 0));
        if (this.target === 1) this.displayed = 1;
        if (text) this.ui.status.string = text;
        if (this.target === 1) this.ui.hint.string = '';
        if (this.target === 0 || this.target === 1) this.paintProgress();
    }

    setRetry(text: string, reason: 'resource' | 'package' | 'login' = 'resource'): void {
        this.ui.retryTitle.string = reason === 'package' ? '更新客户端' : reason === 'login' ? '登录提示' : '加载失败';
        this.ui.retryText.string = reason === 'package' ? '重新检查' : '重新加载';
        this.ui.retryDesc.string = text;
        this.show('retry');
    }

    waitRetry(): Promise<void> {
        return this.waitForButton('retryBtn');
    }

    async confirmUpdate(info: HotUpdatePromptInfo): Promise<void> {
        const bytes = info.size ?? 0;
        const size = bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB'
            : Math.max(1, Math.round(bytes / 1024)) + ' KB';
        const desc = bytes > 0 ? `本次更新需要下载约 ${size} 资源` : '点击下方按钮下载最新资源';
        this.ui.confirmDesc.string = desc;
        this.show('confirm');
        await this.waitForButton('updateBtn');
    }

    // 旋屏复用原按钮。重置或销毁只解绑，不能代替用户确认。
    private waitForButton(key: 'updateBtn' | 'retryBtn'): Promise<void> {
        this.stopWaiting?.();
        return new Promise<void>(resolve => {
            const button = this.ui[key];
            const click = () => {
                this.stopWaiting = undefined;
                resolve();
            };
            button.once(Button.EventType.CLICK, click, this);
            this.stopWaiting = () => {
                button.off(Button.EventType.CLICK, click, this);
                this.stopWaiting = undefined;
            };
        });
    }
}
