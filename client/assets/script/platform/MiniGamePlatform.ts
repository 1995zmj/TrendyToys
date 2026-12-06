import { MiniGameHttpClient } from './HttpClients';
import { MiniGamePackageUpdater } from './PackageUpdater';
import {
    IAuthProvider,
    IDeviceService,
    IHttpClient,
    IPlatform,
    IPackageUpdater,
    MiniGameHost,
} from './PlatformTypes';

/**
 * 微信 / 抖音小游戏公共基类。
 *
 * 两端的网络与震动能力一致，差异集中在登录（子类实现 IAuthProvider）。
 * 这样平台细节只存在于平台层，业务层拿到的始终是 IPlatform。
 */
export abstract class MiniGamePlatform implements IPlatform {
    abstract readonly name: string;
    abstract readonly auth: IAuthProvider;

    readonly http: IHttpClient;
    readonly device: IDeviceService;
    readonly update: IPackageUpdater;

    protected constructor(protected readonly host: MiniGameHost) {
        this.http = new MiniGameHttpClient(host);
        this.device = {
            vibrateShort: () => {
                host.vibrateShort?.({ type: 'light' });
            },
        };
        this.update = new MiniGamePackageUpdater(host);
    }
}
