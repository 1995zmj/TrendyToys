import { BrowserHttpClient } from './HttpClients';
import { NoopPackageUpdater } from './PackageUpdater';
import {
    IAuthProvider,
    IDeviceService,
    IHttpClient,
    IPlatform,
    IPackageUpdater,
    PlatformAuthError,
    PlatformLoginCredential,
    PlatformLoginOption,
    PlatformProfile,
} from './PlatformTypes';

const LOGIN_OPTION: PlatformLoginOption = {
    id: 'web',
    label: '网页',
    buttonLabel: '请在小游戏内登录',
    available: false,
    theme: {
        baseColor: '#E9E1D2',
        depthColor: '#D3C8B5',
        textColor: '#2B2A33',
    },
};

/** 浏览器没有平台账号体系，只提供游客试玩；网络走 fetch。 */
class WebAuthProvider implements IAuthProvider {
    readonly option = LOGIN_OPTION;

    login(): Promise<PlatformLoginCredential> {
        return Promise.reject(
            new PlatformAuthError('LOGIN_UNAVAILABLE', '网页环境不支持平台登录')
        );
    }

    async getProfile(): Promise<PlatformProfile | null> {
        return null;
    }
}

export class WebPlatform implements IPlatform {
    readonly name = 'web';
    readonly auth: IAuthProvider = new WebAuthProvider();
    readonly http: IHttpClient = new BrowserHttpClient();
    readonly update: IPackageUpdater = new NoopPackageUpdater();
    readonly device: IDeviceService = {
        vibrateShort: () => {
            // 浏览器不强制震动，保持静默
        },
    };
}
