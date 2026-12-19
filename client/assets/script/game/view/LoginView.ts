import { _decorator, Button, Color, Sprite } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import { platform } from '../../platform/Platform';
import { AuthError, AuthService, PlayerSession } from '../AuthService';
import { CommonDialog } from '../ui/CommonDialog';
import { layouts, MoontidePage } from './MoontidePage';

const { ccclass } = _decorator;
type EnterLobby = (session: PlayerSession) => Promise<void>;
export interface LoginParams {
    auth: Pick<AuthService, 'loginGuest' | 'loginPlatform' | 'hasGuestCredential'>;
    enter: EnterLobby;
    preview?: () => Promise<void>;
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
                this.buttons.push(this.button(hud + 'wechat', () => this.choosePlatformLogin()));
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

    private choosePlatformLogin(): void {
        if (this.busy) return;
        if (!this.params.auth.hasGuestCredential()) {
            void this.login('platform');
            return;
        }
        // 普通平台登录可能自动创建角色，之后这个平台账号无法再绑定给游客。
        const label = platform.auth.option.label;
        this.modal.show('选择登录方式',
            `想绑定本机游客？请先游客登录，\n再点大厅头像绑定${label}。\n直接登录${label}可能会创建新角色。`, [
                ['游客登录', () => this.login('guest')],
                [label + '登录', () => this.login('platform')],
            ]);
    }

    private async login(method: 'guest' | 'replaceInvalid' | 'platform' | 'preview'): Promise<void> {
        if (this.busy || !this.isValid) return;
        const { auth, enter, preview } = this.params;
        if (method === 'preview' && !preview) return;
        this.busy = true;
        this.modal.close();
        this.unschedule(this.restoreNote);
        this.restoreNote();
        this.buttons.forEach(button => button.interactable = false);
        const path = method === 'platform' ? 'wechat/Text' : 'guest/Text';
        const labels = layouts.map(layout => this.label(layout + '/HUD/' + path));
        const initial = labels[0].string;
        try {
            if (method === 'preview') {
                labels.forEach(label => label.string = '进入大厅…');
                await preview!();
                return;
            }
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
            if (preview && method === 'guest' && error instanceof AuthError &&
                (error.code === 'GUEST_LOGIN_UNAVAILABLE' || error.code === 'NETWORK_ERROR')) {
                const reason = error.code === 'GUEST_LOGIN_UNAVAILABLE' ? '开发服尚未开放游客登录。' : '暂时无法连接开发服。';
                this.modal.show('游客登录暂不可用', reason + '\n可在本机试玩，退出后进度重置。\n不会改动原账号或保存到云端。', [
                    ['本地试玩', () => this.login('preview')], ['重试登录', () => this.login('guest')],
                ]);
            }
            if (method === 'guest' && error instanceof AuthError && error.code === 'GUEST_CREDENTIAL_INVALID') {
                this.modal.show('游客账号无法使用', '新建账号将替换本机游客凭证，原账号将无法从本机恢复。', [
                    ['取消'], ['新建账号', () => this.login('replaceInvalid')],
                ]);
            }
            if (error instanceof AuthError && error.code === 'GUEST_ALREADY_BOUND') {
                const option = platform.auth.option;
                this.modal.show('游客账号已绑定', '请用绑定时的平台账号登录原角色。\n再次游客试玩将创建新角色。',
                    option.available ? [[option.label + '登录', () => this.login('platform')], ['取消']] : [['知道了']]);
            }
        }
    }
}
