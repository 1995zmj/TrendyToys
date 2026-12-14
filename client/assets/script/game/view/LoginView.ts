import { _decorator, Button, Label, UITransform } from 'cc';
import { platform } from '../../platform/Platform';
import { auth, AuthError, PlayerSession } from '../AuthService';
import { IslandPage } from './IslandPage';

const { ccclass } = _decorator;

@ccclass('LoginView')
export class LoginView extends IslandPage {
    private busy = false;
    private buttons: Button[] = [];

    init(enter: (session: PlayerSession) => Promise<void>): void {
        const option = platform.auth.option;
        const platformButton = this.part('wechat');
        const guest = this.part('guest');
        platformButton.active = option.available;
        if (option.available) {
            this.label('wechat/Text').string = option.buttonLabel;
            this.buttons.push(this.button('wechat', () => this.login(false, enter)));
        } else {
            // Web 没有平台登录能力，只显示一个可用入口。
            guest.setPosition(0, (platformButton.position.y + guest.position.y) / 2);
            guest.setScale(1.2, 1.2, 1);
        }
        this.buttons.push(this.button('guest', () => this.login(true, enter)));

        // 尚未提供协议正文，避免把设计稿里的勾选状态当作真实授权。
        for (const name of ['check', 'terms', 'privacy']) this.part('agreement/' + name).active = false;
        const note = this.label('agreement/consent');
        note.node.setPosition(0, 0);
        note.node.getComponent(UITransform)!.width = this.part('agreement').getComponent(UITransform)!.width - 24;
        note.overflow = Label.Overflow.SHRINK;
        note.string = '游客身份仅保存在当前设备';
    }

    private async login(guest: boolean, enter: (session: PlayerSession) => Promise<void>): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        this.buttons.forEach(button => button.interactable = false);
        const label = this.label(guest ? 'guest/Text' : 'wechat/Text');
        const initial = label.string;
        label.string = '登录中…';
        try {
            const session = guest ? auth.loginGuest() : await auth.loginPlatform();
            if (!this.isValid) return;
            label.string = '进入大厅…';
            await enter(session);
        } catch (error) {
            if (!this.isValid) return;
            this.busy = false;
            label.string = initial;
            this.buttons.forEach(button => button.interactable = true);
            if (!(error instanceof AuthError)) console.warn('[LoginView]', error);
            this.message(error instanceof AuthError ? error.message : '进入大厅失败，请重试');
        }
    }
}
