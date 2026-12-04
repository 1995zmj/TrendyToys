import { MiniGamePlatform } from './MiniGamePlatform';
import {
    describeError,
    IAuthProvider,
    MiniGameHost,
    PlatformAuthError,
    PlatformLoginCredential,
    PlatformLoginOption,
    PlatformProfile,
} from './PlatformTypes';

const LOGIN_OPTION: PlatformLoginOption = {
    id: 'douyin',
    label: '抖音',
    buttonLabel: '抖音一键登录',
    available: true,
    theme: {
        baseColor: '#161823',
        depthColor: '#000000',
        textColor: '#FFFFFF',
    },
};

class DouyinAuthProvider implements IAuthProvider {
    readonly option = LOGIN_OPTION;

    constructor(private readonly _host: MiniGameHost) {}

    login(): Promise<PlatformLoginCredential> {
        return new Promise<PlatformLoginCredential>((resolve, reject) => {
            if (typeof this._host.login !== 'function') {
                reject(new PlatformAuthError('LOGIN_UNAVAILABLE', '当前环境不支持抖音登录'));
                return;
            }
            this._host.login({
                success: (res) => {
                    const code = res && res.code;
                    const anonymousCode = res && res.anonymousCode;
                    if (!code && !anonymousCode) {
                        reject(new PlatformAuthError('NO_CREDENTIAL', '未获取到抖音登录凭证'));
                        return;
                    }
                    resolve({
                        endpoint: '/v1/auth/douyin',
                        payload: code ? { code } : { anonymous_code: anonymousCode as string },
                    });
                },
                fail: (err) => {
                    reject(
                        new PlatformAuthError(
                            'LOGIN_FAILED',
                            `抖音登录失败：${describeError(err)}`
                        )
                    );
                },
            });
        });
    }

    async getProfile(): Promise<PlatformProfile | null> {
        // 抖音昵称授权需要用户点击，登录流程不依赖它；后端会生成「抖音玩家xxxx」。
        return null;
    }
}

export class DouyinPlatform extends MiniGamePlatform {
    readonly name = 'douyin';
    readonly auth: IAuthProvider;

    constructor(host: MiniGameHost) {
        super(host);
        this.auth = new DouyinAuthProvider(host);
    }
}
