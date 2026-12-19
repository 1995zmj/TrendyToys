import { _decorator, Button, Color, Label, Sprite } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import { platform } from '../../platform/Platform';
import { LoginPresenter, type LoginParams, type LoginSource, type LoginState } from '../LoginPresenter';
import { BaseView } from '../ui/BaseView';
import { fitPage, layouts, originalPosition, setArtMode } from '../ui/ViewLayout';

const { ccclass } = _decorator;

@ccclass('LoginView')
export class LoginView extends BaseView {
    private presenter!: LoginPresenter;
    private readonly buttons: { source: LoginSource; button: Button; label: Label; caption: string }[] = [];
    private defaultNote = '';

    onAdded(params: LoginParams): boolean {
        const option = platform.auth.option;
        this.presenter = new LoginPresenter(params, option, state => this.render(state));
        this.defaultNote = option.available
            ? `游客登录后，点大厅头像可绑定${option.label}`
            : this.label('portrait/HUD/note').string;
        this.restoreNote();
        for (const layout of layouts) {
            const hud = layout + '/HUD/';
            this.label(hud + 'version').string = 'Ver. ' + oops.config.game.version;
            this.part(hud + 'wechat').active = option.available;
            if (option.available) {
                this.label(hud + 'wechat/Text').string = option.buttonLabel;
                this.bindLoginButton(hud + 'wechat', 'platform');
                // 小游戏里平台登录是主按钮，游客入口降为深色次按钮。
                this.part(hud + 'guest/base').getComponent(Sprite)!.color = new Color(40, 54, 86, 237);
                this.part(hud + 'guest/bunny').active = false;
                this.part(hud + 'guest/arrow').active = false;
                const text = this.label(hud + 'guest/Text');
                text.color = Color.WHITE;
                text.node.setPosition(0, 0);
            }
            this.bindLoginButton(hud + 'guest', 'guest');
            this.button(hud + 'eye', () => setArtMode(this.node, true));
            this.button(layout + '/Restore', () => setArtMode(this.node, false), Button.Transition.NONE);
        }
        return true;
    }

    onBeforeRemove(): void {
        this.presenter?.dispose();
    }

    protected onDestroy(): void {
        this.presenter?.dispose();
        super.onDestroy();
    }

    private bindLoginButton(path: string, source: LoginSource): void {
        const label = this.label(path + '/Text');
        const button = this.button(path, () => this.presenter.login(source));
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
        const layout = fitPage(this.node, { portrait: 0.18, landscape: 0.09 });
        if (!layout) return;
        const { current, portrait, dx, dy, design } = layout;
        const hud = current + '/HUD/';
        const guest = originalPosition(this.part(hud + 'guest'));
        const mini = platform.auth.option.available;
        const offset = mini
            ? originalPosition(this.part(hud + 'wechat')).y - guest.y : 0;
        for (const item of this.part(current + '/HUD').children) {
            const pos = originalPosition(item);
            if (item.name === 'version' || item.name === 'eye') {
                // 小游戏右上角留给系统胶囊，眼睛和版本号并排靠左。
                const right = pos.x + dx;
                const left = pos.x - dx;
                const eye = item.name === 'eye';
                const x = mini ? (eye ? -right : left + 80) : (eye ? right : left);
                item.setPosition(x, pos.y + dy);
                continue;
            }
            // 横屏以左侧标题栏的相对位置为准。竖屏固定标题到顶部，入口到底部。
            const x = portrait ? pos.x : pos.x + 2 * dx * guest.x / design.width;
            const y = pos.y + (portrait ? (item.name === 'brand' ? dy : -dy) : 0);
            const lower = item.name === 'guest' || item.name === 'note';
            item.setPosition(x, lower ? y - offset : y);
        }
    }

    private setNote(error?: string): void {
        for (const layout of layouts) {
            const note = this.label(layout + '/HUD/note');
            note.string = error || this.defaultNote;
            note.color = error ? new Color(255, 227, 166) : new Color(224, 234, 255);
        }
    }

    private restoreNote(): void {
        this.setNote();
    }
}
