import type { PlatformLoginOption } from '../platform/PlatformTypes';
import { AuthError, type AuthService, type PlayerSession } from './AuthService';
import type { DialogScope } from './ui/CommonDialog';

export interface LoginParams {
    auth: Pick<AuthService, 'loginGuest' | 'loginPlatform' | 'hasGuestCredential'>;
    dialog: Pick<DialogScope, 'show' | 'close'>;
    enter(session: PlayerSession): Promise<void>;
    preview?: () => Promise<void>;
}

export type LoginSource = 'guest' | 'platform';
export type LoginState =
    | { phase: 'login' | 'enter'; source: LoginSource }
    | { phase: 'failed'; message: string };
type LoginMethod = LoginSource | 'replaceInvalid' | 'preview';

/** 每次打开登录页独立处理账号选择、登录和失败后的操作。 */
export class LoginPresenter {
    private busy = false;
    private render?: (state: LoginState) => void;

    constructor(
        private readonly params: LoginParams,
        private readonly option: Pick<PlatformLoginOption, 'available' | 'label'>,
        render: (state: LoginState) => void,
    ) {
        this.render = render;
    }

    async login(source: LoginSource): Promise<void> {
        if (source === 'guest') return this.attempt(source);
        if (!this.render || this.busy || !this.option.available) return;
        if (!this.params.auth.hasGuestCredential()) return this.attempt(source);

        // 直接平台登录可能创建新角色，先让持有游客凭证的玩家选择。
        const { label } = this.option;
        this.params.dialog.show('选择登录方式',
            `想绑定本机游客？请先游客登录，\n再点大厅头像绑定${label}。\n直接登录${label}可能会创建新角色。`, [
                ['游客登录', () => this.attempt('guest')],
                [label + '登录', () => this.attempt('platform')],
            ]);
    }

    dispose(): void {
        if (!this.render) return;
        // Oops 移除窗口时立即解除页面引用，迟到的请求和旧弹窗操作都失效。
        this.render = undefined;
        this.params.dialog.close();
    }

    private async attempt(method: LoginMethod): Promise<void> {
        if (!this.render || this.busy) return;
        const { auth, enter, preview, dialog } = this.params;
        if (method === 'preview' && !preview) return;
        this.busy = true;
        dialog.close();
        const source = method === 'platform' ? 'platform' : 'guest';
        try {
            if (method === 'preview') {
                this.render({ phase: 'enter', source });
                await preview!();
                return;
            }
            this.render({ phase: 'login', source });
            const session = method === 'platform'
                ? await auth.loginPlatform()
                : await auth.loginGuest(method === 'guest' ? 'resume' : 'replaceInvalid');
            if (!this.render) return;
            this.render({ phase: 'enter', source });
            await enter(session);
        } catch (error) {
            if (!this.render) return;
            this.busy = false;
            if (!(error instanceof AuthError)) {
                console.warn('[LoginPresenter]', error);
                this.render({ phase: 'failed', message: '进入大厅失败，请重试' });
                return;
            }
            this.render({ phase: 'failed', message: error.message });
            this.offerRecovery(method, error.code);
        }
    }

    private offerRecovery(method: LoginMethod, code: string): void {
        const { dialog, preview } = this.params;
        switch (code) {
            case 'GUEST_LOGIN_UNAVAILABLE':
            case 'NETWORK_ERROR': {
                if (method !== 'guest' || !preview) return;
                const reason = code === 'GUEST_LOGIN_UNAVAILABLE' ? '开发服尚未开放游客登录。' : '暂时无法连接开发服。';
                dialog.show('游客登录暂不可用', reason + '\n可在本机试玩，退出后进度重置。\n不会改动原账号或保存到云端。', [
                    ['本地试玩', () => this.attempt('preview')], ['重试登录', () => this.attempt('guest')],
                ]);
                return;
            }
            case 'GUEST_CREDENTIAL_INVALID':
                if (method !== 'guest') return;
                dialog.show('游客账号无法使用', '新建账号将替换本机游客凭证，\n原账号将无法从本机恢复。', [
                    ['取消'], ['新建账号', () => this.attempt('replaceInvalid')],
                ]);
                return;
            case 'GUEST_ALREADY_BOUND':
                dialog.show('游客账号已绑定', '请用绑定时的平台账号登录原角色。\n再次游客试玩将创建新角色。',
                    this.option.available ? [[this.option.label + '登录', () => this.attempt('platform')], ['取消']] : [['知道了']]);
        }
    }
}
