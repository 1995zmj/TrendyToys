import { _decorator, Button, Color, Sprite } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import { platform } from '../../platform/Platform';
import { AuthError, AuthService, PlayerSession } from '../AuthService';
import { CommonDialog } from '../ui/CommonDialog';
import { layouts, MoontidePage } from './MoontidePage';

const { ccclass } = _decorator;
type EnterLobby = (session: PlayerSession) => Promise<void>;
export interface LoginParams {
    auth: Pick<AuthService, 'loginGuest' | 'loginPlatform'>;
    enter: EnterLobby;
}

@ccclass('LoginView')
export class LoginView extends MoontidePage {
    private busy = false;
    private readonly buttons: Button[] = [];
    private defaultNote = '';
    private params!: LoginParams;
    private readonly modal = CommonDialog.scope();

    onAdded(params: LoginParams): boolean {
        this.params = params;
        const option = platform.auth.option;
        this.defaultNote = this.label('portrait/HUD/note').string;
        for (const layout of layouts) {
            const hud = layout + '/HUD/';
            this.label(hud + 'version').string = 'Ver. ' + oops.config.game.version;
            this.part(hud + 'wechat').active = option.available;
            if (option.available) {
                this.label(hud + 'wechat/Text').string = option.buttonLabel;
                this.buttons.push(this.button(hud + 'wechat', () => this.login('platform')));
                // 小游戏里平台登录是主按钮，游客入口降为深色次按钮。
                this.part(hud + 'guest/base').getComponent(Sprite)!.color = new Color(40, 54, 86, 237);
                this.part(hud + 'guest/bunny').active = false;
                this.part(hud + 'guest/arrow').active = false;
                const text = this.label(hud + 'guest/Text');
                text.color = Color.WHITE;
                text.node.setPosition(0, 0);
            }
            this.buttons.push(this.button(hud + 'guest', () => this.login('guest')));
            this.button(hud + 'eye', () => this.showArt(true));
            this.button(layout + '/Restore', () => this.showArt(false)).transition = Button.Transition.NONE;
        }
        return true;
    }

    onBeforeRemove(): void {
        this.modal.close();
    }

    protected fit(): void {
        const layout = this.fitLayout({ portrait: 0.18, landscape: 0.09 });
        if (!layout) return;
        const { current, portrait, dx, dy, design } = layout;
        const hud = current + '/HUD/';
        const guest = this.originalPosition(this.part(hud + 'guest'));
        const mini = platform.auth.option.available;
        const offset = mini
            ? this.originalPosition(this.part(hud + 'wechat')).y - guest.y : 0;
        for (const item of this.part(current + '/HUD').children) {
            const pos = this.originalPosition(item);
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

    private async login(method: 'guest' | 'replaceInvalid' | 'platform'): Promise<void> {
        if (this.busy || !this.isValid) return;
        const { auth, enter } = this.params;
        this.busy = true;
        this.modal.close();
        this.unschedule(this.restoreNote);
        this.restoreNote();
        this.buttons.forEach(button => button.interactable = false);
        const path = method === 'platform' ? 'wechat/Text' : 'guest/Text';
        const labels = layouts.map(layout => this.label(layout + '/HUD/' + path));
        const initial = labels[0].string;
        try {
            labels.forEach(label => label.string = '登录中…');
            const session = method === 'platform'
                ? await auth.loginPlatform()
                : await auth.loginGuest(method === 'guest' ? 'resume' : 'replaceInvalid');
            if (!this.isValid) return;
            labels.forEach(label => label.string = '进入大厅…');
            await enter(session);
        } catch (error) {
            if (!this.isValid) return;
            this.busy = false;
            labels.forEach(label => label.string = initial);
            this.buttons.forEach(button => button.interactable = true);
            if (!(error instanceof AuthError)) console.warn('[LoginView]', error);
            this.setNote(error instanceof AuthError ? error.message : '进入大厅失败，请重试');
            this.scheduleOnce(this.restoreNote, 4);
            if (method === 'guest' && error instanceof AuthError && error.code === 'GUEST_CREDENTIAL_INVALID') {
                this.modal.show('游客账号无法使用', '新建账号将替换本机游客凭证，原账号将无法从本机恢复。', [
                    ['取消'], ['新建账号', () => this.login('replaceInvalid')],
                ]);
            }
        }
    }
}
