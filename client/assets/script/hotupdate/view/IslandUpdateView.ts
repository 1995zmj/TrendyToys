import { _decorator, Component, Label, Node, UITransform, view } from 'cc';
import type { HotUpdatePromptInfo, IHotUpdateView } from '../HotUpdateTypes';

const { ccclass } = _decorator;

/** 首包热更页。运行时绑定设计节点，让导出的 Prefab 保持独立。 */
@ccclass('IslandUpdateView')
export class IslandUpdateView extends Component implements IHotUpdateView {
    private download!: Node;
    private confirm!: Node;
    private retry!: Node;
    private status!: Label;
    private percent!: Label;
    private fill!: Node;
    private pin!: Node;
    private left = 0;
    private fillWidth = 0;

    init(): void {
        if (this.fillWidth) {
            this.fit();
            this.reset();
            return;
        }
        this.download = this.node.getChildByName('downloadCard')!;
        this.confirm = this.node.getChildByName('confirmCard')!;
        this.retry = this.node.getChildByName('retryCard')!;
        this.status = this.download.getChildByName('status')!.getComponent(Label)!;
        this.percent = this.download.getChildByName('percent')!.getComponent(Label)!;
        const track = this.download.getChildByName('barBg')!;
        this.fill = track.getChildByName('barFill')!;
        this.pin = track.getChildByName('progressPin')!;
        this.fillWidth = this.fill.getComponent(UITransform)!.width;
        this.left = this.fill.position.x - this.fillWidth / 2;
        this.fit();
        this.reset();
    }

    protected onEnable(): void {
        view.on('canvas-resize', this.fit, this);
    }

    protected onDisable(): void {
        view.off('canvas-resize', this.fit, this);
    }

    private fit(): void {
        const size = view.getVisibleSize();
        const design = this.node.getComponent(UITransform)!;
        const x = size.width / design.width;
        const y = size.height / design.height;
        const scale = Math.min(x, y);
        if (scale <= 0) return;
        this.node.setScale(scale, scale, 1);
        const cover = Math.max(x, y) / scale;
        this.node.getChildByName('Background')!.setScale(cover, cover, 1);
    }

    private show(card: Node): void {
        for (const item of [this.download, this.confirm, this.retry]) item.active = item === card;
    }

    reset(): void {
        this.show(this.download);
        this.setProgress(0, '正在检查更新…');
    }

    setText(text: string): void {
        this.status.string = text;
    }

    setProgress(ratio: number, text?: string): void {
        if (text) this.setText(text);
        const fraction = Math.max(0, Math.min(1, ratio));
        const width = -2 * this.left * fraction;
        this.fill.active = width > 0;
        this.fill.setScale(width / this.fillWidth, 1, 1);
        this.fill.setPosition(this.left + width / 2, this.fill.position.y);
        this.pin.setPosition(this.left + width, this.pin.position.y);
        this.percent.string = Math.round(fraction * 100) + '%';
    }

    setRetry(text: string): void {
        const desc = this.retry.getChildByName('retryDesc')!.getComponent(Label)!;
        desc.enableWrapText = true;
        desc.overflow = Label.Overflow.SHRINK;
        desc.string = text;
        this.show(this.retry);
    }

    waitRetry(): Promise<void> {
        return this.waitForButton(this.retry, 'retryBtn');
    }

    async confirmUpdate(info: HotUpdatePromptInfo): Promise<void> {
        const bytes = info.size ?? 0;
        const size = bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB'
            : Math.max(1, Math.round(bytes / 1024)) + ' KB';
        this.confirm.getChildByName('confirmDesc')!.getComponent(Label)!.string = bytes > 0
            ? `本次更新需要下载约 ${size} 资源` : '点击下方按钮下载最新资源';
        this.show(this.confirm);
        await this.waitForButton(this.confirm, 'updateBtn');
        this.show(this.download);
        this.setProgress(0, '正在下载更新…');
    }

    private waitForButton(card: Node, name: string): Promise<void> {
        const button = card.getChildByName(name)!;
        return new Promise(resolve => button.once(Node.EventType.TOUCH_END, () => resolve()));
    }
}
