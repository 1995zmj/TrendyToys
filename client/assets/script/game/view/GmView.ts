import { _decorator, Component, Label, Node, UITransform, view } from 'cc';
import { oops } from '../../../../extensions/oops-plugin-framework/assets/core/Oops';
import { platform } from '../../platform/Platform';
import { auth } from '../AuthService';
import { api } from '../GameApi';
import { Palette } from '../GameConfig';
import { PrefabButton } from '../ui/PrefabButton';
import { hex } from '../ui/UiKit';
import { PanelContext } from './PanelContext';

const { ccclass } = _decorator;

/** GM 调试窗口（prefab: gui/prefab/gm） */
@ccclass('GmView')
export class GmView extends Component {
    private ctx!: PanelContext;
    private mainNode!: Node;
    private confirmNode!: Node;
    private coinLabel!: Label;
    private errorLabel!: Label;
    private confirmErrorLabel!: Label;
    private adding = false;
    private deleting = false;

    async onAdded(data: PanelContext): Promise<boolean> {
        this.ctx = data;
        this._fitRoot();

        this.mainNode = this._find('main')!;
        this.confirmNode = this._find('confirm')!;
        this.mainNode.active = true;
        this.confirmNode.active = false;

        const account = this._find('account')!.getComponent(Label)!;
        account.string = `账号：${this.ctx.session ? this.ctx.session.displayName : ''}`;

        const type = this._find('type')!.getComponent(Label)!;
        type.string = this.ctx.session && this.ctx.session.token
            ? `${platform.auth.option.label}账号`
            : '游客账号';

        this.coinLabel = this._find('coin')!.getComponent(Label)!;
        this.coinLabel.string = `当前金币：${this.ctx.state.coins}`;
        this.errorLabel = this._find('error')!.getComponent(Label)!;
        this.errorLabel.string = '';
        this.confirmErrorLabel = this._find('cError')!.getComponent(Label)!;
        this.confirmErrorLabel.string = '';

        this._setupButtons();
        return true;
    }

    private _setupButtons(): void {
        const addBtn = this._find('addBtn')!.getComponent(PrefabButton)!;
        addBtn.setup({
            label: '+1000 积分',
            baseColor: Palette.mint,
            depthColor: Palette.mintDark,
            labelColor: Palette.ink,
            labelSize: 30,
            onClick: () => {
                void this._addPoints();
            },
        });

        const deleteBtn = this._find('deleteBtn')!.getComponent(PrefabButton)!;
        deleteBtn.setup({
            label: '删除自己的账号',
            baseColor: Palette.coralDeep,
            depthColor: Palette.coralDeepDark,
            labelSize: 28,
            onClick: () => this._showConfirm(),
        });

        const closeBtn = this._find('closeBtn')!.getComponent(PrefabButton)!;
        closeBtn.setup({
            icon: 'close',
            baseColor: Palette.rose,
            radius: 31,
            onClick: () => this._close(),
        });

        const confirmBtn = this._find('confirmBtn')!.getComponent(PrefabButton)!;
        confirmBtn.setup({
            label: '确认删除',
            baseColor: Palette.coralDeep,
            depthColor: Palette.coralDeepDark,
            labelSize: 28,
            onClick: () => {
                void this._deleteSelfAccount(confirmBtn);
            },
        });

        const cancelBtn = this._find('cancelBtn')!.getComponent(PrefabButton)!;
        cancelBtn.setup({
            label: '取消',
            baseColor: Palette.paper,
            depthColor: '#E4D7BE',
            labelColor: Palette.ink,
            labelSize: 24,
            onClick: () => this._showMain(),
        });
    }

    private _showConfirm(): void {
        this.mainNode.active = false;
        this.confirmNode.active = true;
        this.confirmErrorLabel.string = '';
    }

    private _showMain(): void {
        this.confirmNode.active = false;
        this.mainNode.active = true;
    }

    private async _addPoints(): Promise<void> {
        if (this.adding) {
            return;
        }
        this.adding = true;
        this.errorLabel.string = '正在加积分…';
        this.errorLabel.color = hex(Palette.muted);
        try {
            let serverBalance: number | null = null;
            const token = this.ctx.session ? this.ctx.session.token : null;
            if (token) {
                const json = await api.post<{ balance_after?: number }>(
                    '/v1/gm/self/points',
                    { points: 1000 },
                    { token, timeoutMs: 10000 }
                );
                if (!json || json.ok !== true || !json.data) {
                    const message =
                        json && json.error && json.error.message
                            ? String(json.error.message)
                            : '加积分失败';
                    throw new Error(message);
                }
                serverBalance = Number(json.data.balance_after);
            }

            const coins = this.ctx.state.addCoins(1000);
            this.ctx.playSfx('coin');
            this.ctx.refreshHud();
            this.coinLabel.string = `当前金币：${coins}`;
            this.errorLabel.color = hex(Palette.mintDark);
            this.errorLabel.string =
                serverBalance !== null ? `云端积分余额：${serverBalance}` : '游客账号：只加本机金币';
        } catch (err) {
            this.errorLabel.color = hex(Palette.coralDeep);
            this.errorLabel.string = (err as Error)?.message || '加积分失败';
        } finally {
            this.adding = false;
        }
    }

    private async _deleteSelfAccount(confirmBtn: PrefabButton): Promise<void> {
        if (this.deleting) {
            return;
        }
        this.deleting = true;
        confirmBtn.setEnabled(false);
        this.confirmErrorLabel.string = '正在删除…';
        try {
            const token = this.ctx.session ? this.ctx.session.token : null;
            if (token) {
                const json = await api.post<unknown>(
                    '/v1/gm/self/delete',
                    {},
                    { token, timeoutMs: 10000 }
                );
                if (!json || json.ok !== true) {
                    const message =
                        json && json.error && json.error.message
                            ? String(json.error.message)
                            : '删除失败，请重试';
                    throw new Error(message);
                }
            }
            this.ctx.state.clearSave();
            auth.logout();
            this.deleting = false;
            this._close();
            this.ctx.switchAccount?.();
        } catch (err) {
            this.deleting = false;
            confirmBtn.setEnabled(true);
            this.confirmErrorLabel.string = (err as Error)?.message || '删除失败，请重试';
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
