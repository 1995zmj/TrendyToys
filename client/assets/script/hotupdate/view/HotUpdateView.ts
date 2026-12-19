import { _decorator, Button, Component, Label, Node, sys, UITransform, view } from 'cc';
import UIButton from 'db://oops-framework/libs/gui/button/UIButton';
import { oops } from 'db://oops-framework/core/Oops';
import type { HotUpdatePromptInfo, IHotUpdateView } from '../HotUpdateTypes';

const { ccclass } = _decorator;

function bindPage(root: Node) {
    const part = (path: string) => root.getChildByPath(path)!;
    const label = (path: string, wrap = false) => {
        const text = part(path).getComponent(Label)!;
        text.enableWrapText = wrap;
        text.overflow = Label.Overflow.SHRINK;
        return text;
    };
    const button = (path: string) => {
        const node = part(path);
        const control = node.getComponent(Button) ?? node.addComponent(UIButton);
        control.transition = Button.Transition.SCALE;
        control.zoomScale = 0.95;
        return node;
    };
    label('version').string = 'Ver. ' + oops.config.game.version;
    const anchors = ['version', 'brand', 'downloadCard', 'confirmCard', 'retryCard'].map(name => {
        const node = part(name);
        return { node, x: node.position.x, y: node.position.y };
    });
    return {
        root, anchors, design: root.getComponent(UITransform)!,
        background: part('Background'), shade: part('shade'), promptShade: root.getChildByName('promptShade'),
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
export class HotUpdateView extends Component implements IHotUpdateView {
    private pages: ReturnType<typeof bindPage>[] = [];
    private stopWaiting?: () => void;
    private elapsed = 0;
    private target: number | null = null;
    private displayed = 0;

    onAdded(): boolean {
        if (!this.pages.length) {
            this.pages = ['portrait', 'landscape'].map(name => bindPage(this.node.getChildByName(name)!));
            this.reset();
        }
        this.fit();
        return true;
    }

    protected onEnable(): void {
        view.on('canvas-resize', this.fit, this);
        this.fit();
    }

    protected onDisable(): void {
        view.off('canvas-resize', this.fit, this);
    }

    protected onDestroy(): void {
        this.stopWaiting?.();
    }

    private fit(): void {
        const { width, height } = view.getVisibleSize();
        if (!this.pages.length || !width || !height) return;
        const area = sys.getSafeAreaRect();
        const safe = area.width > 0 && area.height > 0 && area.xMax <= width + 1 && area.yMax <= height + 1;
        const w = safe ? area.width : width, h = safe ? area.height : height;
        const x = safe ? area.center.x - width / 2 : 0, y = safe ? area.center.y - height / 2 : 0;
        const portrait = h >= w;
        const page = this.pages[portrait ? 0 : 1];
        for (const item of this.pages) item.root.active = item === page;
        const design = page.design;
        const scale = Math.min(w / design.width, h / design.height);
        this.node.setScale(scale, scale, 1);
        this.node.setPosition(x, y);

        // 插画与遮罩覆盖完整画布。交互区始终按原始坐标贴合安全区。
        const sw = width / scale, sh = height / scale;
        const cover = Math.max(sw / design.width, sh / design.height);
        page.background.setScale(cover, cover, 1);
        page.background.setPosition(-x / scale, -y / scale);
        for (const shade of [page.shade, page.promptShade]) {
            if (!shade) continue;
            shade.getComponent(UITransform)!.setContentSize(sw, sh);
            shade.setPosition(-x / scale, -y / scale);
        }
        const dx = (w / scale - design.width) / 2, dy = (h / scale - design.height) / 2;
        for (const { node, x, y } of page.anchors) {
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
