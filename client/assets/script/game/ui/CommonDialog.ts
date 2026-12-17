import { _decorator, BlockInputEvents, Button, Component, instantiate, Label, Node, Prefab, UITransform, view } from 'cc';
import { oops } from '../../../../extensions/oops-plugin-framework/assets/core/Oops';
import { CommonDialogAsset } from './UIConfig';

const { ccclass } = _decorator;
export type DialogAction = [caption: string, onClick?: () => void | Promise<void>];
export type DialogActions = [DialogAction] | [DialogAction, DialogAction];

/** 页面级弹窗。预制体只依赖共享切图，关闭页面时随父节点释放。 */
@ccclass('CommonDialog')
export class CommonDialog extends Component {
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

    static async loadPrefab(): Promise<Prefab> {
        const { bundle, prefab } = CommonDialogAsset;
        const asset = await oops.res.load(bundle, prefab, Prefab);
        if (!asset) throw new Error('无法加载公共弹窗 ' + prefab);
        return asset;
    }

    /** 挂到已做安全区适配的页面根节点，每页只绑定一次。 */
    static attach(parent: Node, prefab: Prefab): CommonDialog {
        const root = instantiate(prefab);
        root.active = false;
        parent.addChild(root);
        const dialog = root.addComponent(CommonDialog);
        dialog.bind();
        return dialog;
    }

    private bind(): void {
        const part = (name: string) => {
            const child = this.node.getChildByPath(name);
            if (!child) throw new Error('公共弹窗缺少节点 ' + name);
            return child;
        };
        const bindButton = (name: string, click: () => void) => {
            const node = part(name);
            const button = node.addComponent(Button);
            button.transition = Button.Transition.SCALE;
            button.zoomScale = 0.95;
            node.on(Button.EventType.CLICK, click, this);
            return button;
        };
        this.node.addComponent(BlockInputEvents);
        part('shade').addComponent(BlockInputEvents);
        this.shade = part('shade').getComponent(UITransform)!;
        this.title = part('title').getComponent(Label)!;
        this.body = part('body').getComponent(Label)!;
        this.slot = part('content');
        this.closeButton = bindButton('close', () => this.close());
        this.buttons = ['primary', 'secondary'].map((name, index) => ({
            button: bindButton(name, () => this.choose(index)),
            caption: part(name + '/caption').getComponent(Label)!,
        }));
    }

    protected onEnable(): void {
        this.fit();
        view.on('canvas-resize', this.fit, this);
    }

    protected onDisable(): void {
        view.off('canvas-resize', this.fit, this);
    }

    private fit(): void {
        const { width, height } = view.getVisibleSize();
        const { position, scale } = this.node.parent!;
        if (!scale.x || !scale.y) return;
        this.shade.setContentSize(width / scale.x, height / scale.y);
        this.shade.node.setPosition(-position.x / scale.x, -position.y / scale.y);
    }

    show(title: string, body: string, actions: DialogActions = [['确定']]): void {
        this.present(title, body, actions);
    }

    /** 自定义内容沿用原节点及其监听，关闭或切换弹窗时归还给调用页。 */
    showContent(title: string, content: Node): void {
        this.present(title, content, []);
    }

    private present(title: string, content: string | Node, actions: DialogAction[]): void {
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
        node.active = false;
        node.setParent(parent);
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

    close(): void {
        this.revision++;
        this.actions = [];
        this.restoreContent();
        this.node.active = false;
    }
}
