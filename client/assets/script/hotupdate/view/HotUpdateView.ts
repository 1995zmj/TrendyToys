import { _decorator, Button, Label, Node, UITransform } from 'cc';
import UIButton from 'db://oops-framework/libs/gui/button/UIButton';
import { oops } from 'db://oops-framework/core/Oops';
import { BaseView } from '../../game/ui/BaseView';
import { prepareButton } from '../../game/ui/GameButton';
import { fitPage, layouts, originalPosition } from '../../game/ui/ViewLayout';
import type { HotUpdatePromptInfo, IHotUpdateView } from '../HotUpdateTypes';

const { ccclass } = _decorator;

function bindPage(root: Node, part: (path: string) => Node) {
    const label = (path: string, wrap = false) => {
        const text = part(path).getComponent(Label)!;
        text.enableWrapText = wrap;
        text.overflow = Label.Overflow.SHRINK;
        return text;
    };
    const button = (path: string) => prepareButton(part(path), UIButton).node;
    label('version').string = 'Ver. ' + oops.config.game.version;
    const anchors = ['version', 'brand', 'downloadCard', 'confirmCard', 'retryCard'].map(part);
    return {
        root, anchors, shade: part('shade'), promptShade: root.getChildByName('promptShade'),
        glow: part('Background/wishGlow'),
        download: part('downloadCard'), confirm: part('confirmCard'), retry: part('retryCard'),
        status: label('downloadCard/status'), percent: label('downloadCard/percent'), hint: label('downloadCard/hint'),
        track: part('downloadCard/barBg').getComponent(UITransform)!,
        fill: part('downloadCard/barBg/barFill'), pin: part('downloadCard/barBg/progressPin'),
        confirmDesc: label('confirmCard/confirmDesc', true), retryDesc: label('retryCard/retryDesc', true),
        retryTitle: label('retryCard/title'), retryText: label('retryCard/retryBtn/Text'),
        updateBtn: button('confirmCard/updateBtn'), retryBtn: button('retryCard/retryBtn'),
    };
}

/** 首包热更页。两个方向共用一次更新流程，加载 game 包前即可独立显示。 */
@ccclass('HotUpdateView')
export class HotUpdateView extends BaseView implements IHotUpdateView {
    private pages: ReturnType<typeof bindPage>[] = [];
    private stopWaiting?: () => void;
    private elapsed = 0;
    private target: number | null = null;
    private displayed = 0;

    onAdded(): boolean {
        if (!this.pages.length) {
            this.pages = layouts.map(name => bindPage(this.part(name), path => this.part(name + '/' + path)));
            this.reset();
        }
        this.fit();
        return true;
    }

    protected onDestroy(): void {
        this.stopWaiting?.();
        super.onDestroy();
    }

    protected fit(): void {
        if (!this.pages.length) return;
        const layout = fitPage(this.node);
        if (!layout) return;
        const { portrait, design, dx, dy, fill } = layout;
        const page = this.pages[portrait ? 0 : 1];
        fill(page.shade);
        if (page.promptShade) fill(page.promptShade);
        for (const node of page.anchors) {
            const { x, y } = originalPosition(node);
            if (node.name === 'version') node.setPosition(x - dx, y + dy);
            else if (node === page.download) node.setPosition(x, y - dy);
            else if (portrait) node.setPosition(x, y + (node.name === 'brand' ? dy : -dy));
            else node.setPosition(x * (1 + 2 * dx / design.width), y);
        }
        this.paintProgress(page);
    }

    protected update(dt: number): void {
        this.elapsed += dt;
        const page = this.pages.find(item => item.root.active);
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
        this.paintProgress(page);
    }

    private paintProgress({ track, fill, pin, percent }: ReturnType<typeof bindPage>): void {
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
        for (const page of this.pages) {
            page.download.active = card === 'download';
            page.confirm.active = card === 'confirm';
            page.retry.active = card === 'retry';
            if (page.promptShade) page.promptShade.active = card !== 'download';
        }
    }

    reset(): void {
        this.stopWaiting?.();
        this.setText('正在检查更新…');
    }

    setText(text: string, hint = ''): void {
        this.target = null;
        this.displayed = 0;
        this.show('download');
        for (const page of this.pages) {
            page.status.string = text;
            page.hint.string = hint;
            this.paintProgress(page);
        }
    }

    setProgress(ratio: number, text?: string): void {
        this.target = Math.max(this.target ?? 0, Math.min(1, ratio || 0));
        if (this.target === 1) this.displayed = 1;
        for (const page of this.pages) {
            if (text) page.status.string = text;
            if (this.target === 1) {
                page.hint.string = '';
                this.paintProgress(page);
            }
        }
    }

    setRetry(text: string, reason: 'resource' | 'package' | 'login' = 'resource'): void {
        for (const page of this.pages) {
            page.retryTitle.string = reason === 'package' ? '更新客户端' : reason === 'login' ? '登录提示' : '加载失败';
            page.retryText.string = reason === 'package' ? '重新检查' : '重新加载';
            page.retryDesc.string = text;
        }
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
        for (const page of this.pages) page.confirmDesc.string = desc;
        this.show('confirm');
        await this.waitForButton('updateBtn');
    }

    // 两侧按钮同时监听，首次点击后一起解绑。转屏和销毁不会被当作用户确认。
    private waitForButton(key: 'updateBtn' | 'retryBtn'): Promise<void> {
        this.stopWaiting?.();
        return new Promise<void>(resolve => {
            const click = () => {
                this.stopWaiting?.();
                resolve();
            };
            for (const page of this.pages) page[key].on(Button.EventType.CLICK, click, this);
            this.stopWaiting = () => {
                for (const page of this.pages) page[key].off(Button.EventType.CLICK, click, this);
                this.stopWaiting = undefined;
            };
        });
    }
}
