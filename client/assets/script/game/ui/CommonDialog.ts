import { _decorator, BlockInputEvents, Button, Component, isValid, Label, Node, sys, UITransform, view } from 'cc';
import { Pages } from './Pages';
import { bindButton } from './GameButton';
import { UIID } from './UIAssets';

const { ccclass } = _decorator;
export type DialogAction = [caption: string, onClick?: () => void | Promise<void>];
export type DialogActions = [DialogAction] | [DialogAction, DialogAction];

export interface DialogParams { title: string; content: string | Node; actions?: DialogAction[]; owner?: symbol; }
export interface DialogScope {
    show(title: string, content: string, actions?: DialogActions): void;
    showContent(title: string, content: Node): void;
    close(): void;
}

/** Oops 弹窗层中的独立 View，设计预制体保持纯资源。 */
@ccclass('CommonDialog')
export class CommonDialog extends Component {
    private static current?: CommonDialog;
    private static requested: DialogParams | null = null;
    private static opening = false;
    private params?: DialogParams;
    private bound = false;
    private title!: Label;
    private body!: Label;
    private slot!: Node;
    private shade!: UITransform;
    private closeButton!: Button;
    private buttons!: { button: Button; caption: Label }[];
    private actions: DialogAction[] = [];
    private custom?: { node: Node; parent: Node | null };
    private revision = 0;
    private busy = false;

    /** 页面持有自己的弹窗入口，离开时仅撤销自己发起的请求，包括仍在加载的请求。 */
    static scope(): DialogScope {
        const owner = Symbol();
        return {
            show: (title, content, actions) => this.request({ title, content, actions, owner }),
            showContent: (title, content) => this.request({ title, content, actions: [], owner }),
            close: () => {
                if (this.requested?.owner === owner) this.close();
            },
        };
    }

    static show(title: string, content: string, actions: DialogActions = [['确定']]): void {
        this.request({ title, content, actions });
    }

    /** 自定义内容沿用原节点及监听，关闭或切换弹窗时归还给调用页。 */
    static showContent(title: string, content: Node): void {
        this.request({ title, content, actions: [] });
    }

    static close(): void {
        this.requested = null;
        if (this.current) Pages.close(UIID.CommonDialog);
    }

    private static request(params: DialogParams): void {
        this.requested = params;
        if (this.current) {
            this.current.present(params);
        } else if (!this.opening) {
            this.opening = true;
            void this.openRequested(params);
        }
    }

    private static async openRequested(initial: DialogParams): Promise<void> {
        try {
            const dialog = await Pages.open(UIID.CommonDialog, initial);
            if (!this.requested) {
                Pages.close(UIID.CommonDialog);
            } else if (this.current === dialog && dialog.params !== this.requested) {
                dialog.present(this.requested);
            }
        } catch (error) {
            if (this.requested === initial) this.requested = null;
            console.warn('[CommonDialog] 打开失败', error);
        } finally {
            this.opening = false;
            // 关闭与重新打开可能发生在同一次异步加载期间，保留最后一次请求。
            if (this.requested && !this.current) this.request(this.requested);
        }
    }

    onAdded(params: DialogParams): boolean {
        this.bind();
        CommonDialog.current = this;
        const latest = CommonDialog.opening ? CommonDialog.requested : params;
        if (latest) this.present(latest);
        else this.node.active = false;
        this.fit();
        return true;
    }

    onBeforeRemove(): void {
        this.revision++;
        this.actions = [];
        this.restoreContent();
        if (CommonDialog.current === this) {
            CommonDialog.current = undefined;
            if (CommonDialog.requested === this.params) CommonDialog.requested = null;
        }
    }

    protected onDestroy(): void {
        this.onBeforeRemove();
    }

    private bind(): void {
        if (this.bound) return;
        const part = (name: string) => {
            const child = this.node.getChildByPath(name);
            if (!child) throw new Error('公共弹窗缺少节点 ' + name);
            return child;
        };
        if (!this.node.getComponent(BlockInputEvents)) this.node.addComponent(BlockInputEvents);
        if (!part('shade').getComponent(BlockInputEvents)) part('shade').addComponent(BlockInputEvents);
        this.shade = part('shade').getComponent(UITransform)!;
        this.title = part('title').getComponent(Label)!;
        this.body = part('body').getComponent(Label)!;
        this.slot = part('content');
        this.closeButton = bindButton(part('close'), () => this.close(), this);
        this.buttons = ['primary', 'secondary'].map((name, index) => ({
            button: bindButton(part(name), () => this.choose(index), this),
            caption: part(name + '/caption').getComponent(Label)!,
        }));
        this.bound = true;
    }

    protected onEnable(): void {
        this.fit();
        view.on('canvas-resize', this.fit, this);
    }

    protected onDisable(): void {
        view.off('canvas-resize', this.fit, this);
    }

    private fit(): void {
        if (!this.bound) return; // 动态挂载会先触发 onEnable，再由 Pages 调用 onAdded。
        const { width, height } = view.getVisibleSize();
        if (!width || !height) return;
        const area = sys.getSafeAreaRect();
        const safe = area.width > 0 && area.height > 0 && area.xMax <= width + 1 && area.yMax <= height + 1;
        const w = safe ? area.width : width, h = safe ? area.height : height;
        const portrait = h >= w;
        const scale = Math.min(w / (portrait ? 750 : 1920), h / (portrait ? 1334 : 1080));
        const x = safe ? area.center.x - width / 2 : 0;
        const y = safe ? area.center.y - height / 2 : 0;
        this.node.setPosition(x, y);
        this.node.setScale(scale, scale, 1);
        this.shade.setContentSize(width / scale, height / scale);
        this.shade.node.setPosition(-x / scale, -y / scale);
    }

    private present(params: DialogParams): void {
        const { title, content, actions = [['确定']] } = params;
        if (typeof content !== 'string' && !isValid(content, true)) throw new Error('弹窗内容已释放');
        this.params = params;
        this.revision++;
        this.restoreContent();
        this.setBusy(false);
        this.title.string = title;
        this.actions = actions;
        this.body.node.active = typeof content === 'string';
        this.slot.active = typeof content !== 'string';
        if (typeof content === 'string') {
            this.body.string = content;
        } else {
            this.custom = { node: content, parent: content.parent };
            content.setParent(this.slot);
            content.active = true;
        }
        this.buttons.forEach(({ button, caption }, index) => {
            const action = actions[index];
            button.node.active = !!action;
            if (!action) return;
            button.node.setPosition(actions.length === 1 ? 0 : index ? 128 : -128, -115);
            caption.string = action[0];
        });
        this.node.setSiblingIndex(this.node.parent!.children.length - 1);
        this.node.active = true;
    }

    private restoreContent(): void {
        if (!this.custom) return;
        const { node, parent } = this.custom;
        this.custom = undefined;
        if (!isValid(node, true)) return;
        node.active = false;
        node.setParent(parent && isValid(parent, true) ? parent : null);
    }

    private setBusy(busy: boolean): void {
        this.busy = busy;
        this.closeButton.interactable = !busy;
        for (const { button } of this.buttons) button.interactable = !busy;
    }

    private async choose(index: number): Promise<void> {
        const action = this.actions[index];
        if (this.busy || !action) return;
        const revision = this.revision;
        this.setBusy(true);
        try {
            await action[1]?.();
            // 回调可能已打开下一个弹窗，或通过退出登录销毁了本页。
            if (this.isValid && this.revision === revision) this.close();
        } catch (error) {
            if (this.isValid && this.revision === revision) this.setBusy(false);
            console.warn('[CommonDialog] 操作失败', error);
        }
    }

    private close(): void {
        if (CommonDialog.current === this) CommonDialog.close();
    }
}
