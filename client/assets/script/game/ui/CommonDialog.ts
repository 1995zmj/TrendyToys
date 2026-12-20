import { _decorator, BlockInputEvents, Button, isValid, Label, Node } from 'cc';
import { BaseView } from './BaseView';
import { GameButton, prepareButton } from './GameButton';
import { Pages } from './Pages';
import { UIID } from './UIAssets';
import { fitRoot, readViewport } from './ViewLayout';

const { ccclass } = _decorator;
export type DialogAction = [caption: string, onClick?: () => void | Promise<void>];
export type DialogActions = [DialogAction] | [DialogAction, DialogAction];

export interface DialogParams { title: string; content: string | Node; actions?: DialogAction[]; owner?: symbol; }
export interface DialogScope {
    isOpen(): boolean;
    show(title: string, content: string, actions?: DialogActions): void;
    showContent(title: string, content: Node): void;
    close(): void;
}

/** 公共预制体由 Oops 的 PopUp 层打开，同时兼容旧包的纯节点预制体。 */
@ccclass('CommonDialog')
export class CommonDialog extends BaseView {
    private static current?: CommonDialog;
    private static requested: DialogParams | null = null;
    private static opening = false;
    private params?: DialogParams;
    private bound = false;
    private title!: Label;
    private body!: Label;
    private slot!: Node;
    private shade!: Node;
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
            isOpen: () => this.requested?.owner === owner,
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
        super.onDestroy();
    }

    private bind(): void {
        if (this.bound) return;
        this.shade = this.part('shade');
        if (!this.node.getComponent(BlockInputEvents)) this.node.addComponent(BlockInputEvents);
        if (!this.shade.getComponent(BlockInputEvents)) this.shade.addComponent(BlockInputEvents);
        this.title = this.label('title');
        this.body = this.label('body');
        this.slot = this.part('content');
        this.closeButton = prepareButton(this.part('close'), GameButton);
        this.buttons = ['primary', 'secondary'].map(name => ({
            button: prepareButton(this.part(name), GameButton),
            caption: this.label(name + '/caption'),
        }));
        // 仅绑定按钮组件，在挂载调用方提供的内容之前完成，避免接管其点击事件。
        this.setButton(false);
        this.bound = true;
    }

    protected fit(): void {
        if (!this.bound) return; // 动态挂载会先触发 onEnable，再由 Pages 调用 onAdded。
        const viewport = readViewport();
        if (!viewport) return;
        const design = viewport.portrait ? { width: 750, height: 1334 } : { width: 1920, height: 1080 };
        fitRoot(this.node, viewport, design).fill(this.shade);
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
        // Oops 对预制体自带的组件先调用 onAdded，再把节点挂到弹窗层。
        if (this.node.parent) this.node.setSiblingIndex(this.node.parent.children.length - 1);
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

    // Oops GameComponent.setButton 按预制体中的 primary、secondary、close 节点名匹配。
    private primary(): Promise<void> { return this.choose(0); }
    private secondary(): Promise<void> { return this.choose(1); }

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
