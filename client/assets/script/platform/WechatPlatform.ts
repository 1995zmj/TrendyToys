import { MiniGamePlatform } from './MiniGamePlatform';
import {
    describeError,
    IAuthProvider,
    MiniGameHost,
    MiniGameProfileResult,
    PlatformAuthError,
    PlatformLoginCredential,
    PlatformLoginOption,
    PlatformProfile,
} from './PlatformTypes';

const LOGIN_OPTION: PlatformLoginOption = {
    id: 'wechat',
    label: '微信',
    buttonLabel: '微信一键登录',
    available: true,
    theme: {
        baseColor: '#07C160',
        depthColor: '#059A4C',
        textColor: '#FFFFFF',
        icon: 'wechat',
        labelOffsetX: 24,
    },
};

class WechatAuthProvider implements IAuthProvider {
    readonly option = LOGIN_OPTION;

    constructor(private readonly _host: MiniGameHost) {}

    login(): Promise<PlatformLoginCredential> {
        return new Promise<PlatformLoginCredential>((resolve, reject) => {
            if (typeof this._host.login !== 'function') {
                reject(new PlatformAuthError('LOGIN_UNAVAILABLE', '当前环境不支持微信登录'));
                return;
            }
            this._host.login({
                success: (res) => {
                    const code = res && res.code;
                    if (!code) {
                        reject(new PlatformAuthError('NO_CREDENTIAL', '未获取到微信登录凭证'));
                        return;
                    }
                    resolve({ endpoint: '/v1/auth/wechat', payload: { code } });
                },
                fail: (err) => {
                    reject(
                        new PlatformAuthError(
                            'LOGIN_FAILED',
                            `微信登录失败：${describeError(err)}`
                        )
                    );
                },
            });
        });
    }

    getProfile(): Promise<PlatformProfile | null> {
        return new Promise<PlatformProfile | null>((resolve) => {
            let settled = false;
            const finish = (profile: PlatformProfile | null): void => {
                if (settled) {
                    return;
                }
                settled = true;
                clearTimeout(timer);
                resolve(profile);
            };
            const timer = setTimeout(() => finish(null), 10000);
            const success = (res: MiniGameProfileResult): void => {
                const info = res && (res.userInfo || res);
                if (!info || !info.nickName) {
                    finish(null);
                    return;
                }
                finish({
                    nickname: String(info.nickName),
                    avatarUrl: info.avatarUrl ? String(info.avatarUrl) : undefined,
                });
            };
            const fail = (): void => finish(null);

            // 新版本优先 getUserProfile；旧基础库回退 getUserInfo。
            if (typeof this._host.getUserProfile === 'function') {
                this._host.getUserProfile({
                    desc: '用于显示玩家昵称',
                    success,
                    fail,
                });
            } else if (typeof this._host.getUserInfo === 'function') {
                this._host.getUserInfo({ withCredentials: false, success, fail });
            } else {
                finish(null);
            }
        });
    }
}

export class WechatPlatform extends MiniGamePlatform {
    readonly name = 'wechat';
    readonly auth: IAuthProvider;

    constructor(host: MiniGameHost) {
        super(host);
        this.auth = new WechatAuthProvider(host);
    }
}
