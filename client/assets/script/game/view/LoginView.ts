import { _decorator, Button, Color, Label, Node } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import { platform } from '../../platform/Platform';
import { LoginPresenter, type LoginParams, type LoginSource, type LoginState } from '../LoginPresenter';
import { LoginBinding } from '../bindings/LoginBinding';
import { BaseView } from '../ui/BaseView';
import { fitPage, originalPosition, setArtMode } from '../ui/ViewLayout';

const { ccclass } = _decorator;

@ccclass('LoginView')
export class LoginView extends BaseView {
    private binding?: LoginBinding;
    private get ui(): LoginBinding { return this.binding ??= this.requireBinding(LoginBinding); }
    private presenter!: LoginPresenter;
    private readonly buttons: { source: LoginSource; button: Button; label: Label; caption: string }[] = [];
    private defaultNote = '';

    onAdded(params: LoginParams): boolean {
        const ui = this.ui;
        const option = platform.auth.option;
        this.presenter = new LoginPresenter(params, option, state => this.render(state));
        this.defaultNote = option.available
            ? `游客登录后，点大厅头像可绑定${option.label}`
            : ui.note.string;
        this.restoreNote();
        ui.versionText.string = 'Ver. ' + oops.config.game.version;
        ui.platformButton.active = option.available;
        if (option.available) {
            ui.platformText.string = option.buttonLabel;
            this.bindLoginButton(ui.platformButton, ui.platformText, 'platform');
            // 小游戏里平台登录是主按钮，游客入口降为深色次按钮。
            ui.guestBase.color = new Color(40, 54, 86, 237);
            for (const icon of ui.guestIcons) icon.active = false;
            ui.guestText.color = Color.WHITE;
        }
        this.bindLoginButton(ui.guestButton, ui.guestText, 'guest');
        this.button(ui.eye, () => setArtMode(ui, true));
        this.button(ui.restore, () => setArtMode(ui, false), Button.Transition.NONE);
        return true;
    }

    onBeforeRemove(): void {
        this.presenter?.dispose();
    }

    protected onDestroy(): void {
        this.presenter?.dispose();
        super.onDestroy();
    }

    private bindLoginButton(node: Node, label: Label, source: LoginSource): void {
        const button = this.button(node, () => this.presenter.login(source));
        this.buttons.push({ source, button, label, caption: label.string });
    }

    private render(state: LoginState): void {
        this.unschedule(this.restoreNote);
        const progress = state.phase === 'login' ? '登录中…' : '进入大厅…';
        for (const { source, button, label, caption } of this.buttons) {
            button.interactable = state.phase === 'failed';
            label.string = state.phase !== 'failed' && state.source === source ? progress : caption;
        }
        if (state.phase === 'failed') {
            this.setNote(state.message);
            this.scheduleOnce(this.restoreNote, 4);
        } else {
            this.restoreNote();
        }
    }

    protected fit(): void {
        const ui = this.ui;
        const layout = fitPage(this.node, ui, { portrait: 0.18, landscape: 0.09 });
        if (!layout) return;
        const { portrait, dx, dy, design } = layout;
        const guest = originalPosition(ui.guestButton);
        const mini = platform.auth.option.available;
        if (mini) ui.guestText.node.setPosition(0, 0);
        const offset = mini ? originalPosition(ui.platformButton).y - guest.y : 0;
        for (const item of ui.hud.children) {
            const pos = originalPosition(item);
            if (item === ui.versionText.node || item === ui.eye) {
                // 小游戏右上角留给系统胶囊，眼睛和版本号并排靠左。
                const right = pos.x + dx;
                const left = pos.x - dx;
                const eye = item === ui.eye;
                const x = mini ? (eye ? -right : left + 80) : (eye ? right : left);
                item.setPosition(x, pos.y + dy);
                continue;
            }
            // 横屏以左侧标题栏的相对位置为准。竖屏固定标题到顶部，入口到底部。
            const x = portrait ? pos.x : pos.x + 2 * dx * guest.x / design.width;
            const y = pos.y + (portrait ? (item === ui.brand ? dy : -dy) : 0);
            const lower = item === ui.guestButton || item === ui.note.node;
            item.setPosition(x, lower ? y - offset : y);
        }
    }

    private setNote(error?: string): void {
        const note = this.ui.note;
        note.string = error || this.defaultNote;
        note.color = error ? new Color(255, 227, 166) : new Color(224, 234, 255);
    }

    private restoreNote(): void {
        this.setNote();
    }
}
