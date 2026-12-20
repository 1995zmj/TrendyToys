import { assetManager } from 'cc';
import { PREVIEW } from 'cc/env';
import { oops } from 'db://oops-framework/core/Oops';
import type { NetworkManager } from '../network/NetworkManager';
import { platform } from '../platform/Platform';
import { clearGameTables, loadGameTables } from '../game/GameTables';
import { UIID } from '../game/ui/UIAssets';
import { Pages } from '../game/ui/Pages';
import { HotUpdateStore } from './HotUpdateStore';
import {
    compareVersion,
    GameVersionInfo,
    HotUpdateConfig,
    HotUpdateOutcome,
    IHotUpdateView,
} from './HotUpdateTypes';
import { fetchRemoteVersion } from './RemoteVersion';
import { RemoteBundleUpdater } from './RemoteBundleUpdater';

type OpenLogin = () => Promise<void>;

/** 检查版本、确认下载并交接登录页。每次尝试最多回退一次，之后等待玩家重试。 */
export class HotUpdateManager {
    /** 玩家已经确认过的目标版本；失败重试时不再重复弹窗。 */
    private confirmedVersion = '';
    /** 同一次启动中，重新检查超时不能解除已确认的整包更新要求。 */
    private packageMessage = '';

    constructor(private readonly net: Pick<NetworkManager, 'loadRemoteJson'>) {}

    /** 资源就绪后启动登录页，交接完成前保留首包画面。 */
    async run(openLogin?: OpenLogin): Promise<boolean> {
        this.confirmedVersion = '';
        this.packageMessage = '';
        // 小游戏整包更新独立于资源热更：逻辑修复只能走平台审核 + 整包更新
        platform.update.listen();

        const cfg = this.getConfig();
        const bundleName = cfg.bundle || 'game';

        // 本地启动共用界面，但不请求版本、不读写远端版本缓存。
        const local = PREVIEW || !cfg.enabled || !cfg.versionUrl?.trim();
        const view = await this.openView();

        while (true) {
            view?.reset();
            const outcome = local
                ? await this.launch(view, bundleName, openLogin)
                : await this.attempt(view, cfg, bundleName, openLogin);
            if (outcome === 'ok') {
                if (view) this.closeView();
                return true;
            }
            if (outcome === 'login') {
                view?.setRetry('登录页加载失败，请重新加载', 'login');
            } else if (outcome === 'resource' || outcome === 'tables') {
                view?.setRetry(local ? '游戏资源加载失败，请重试' : '资源更新失败，请检查网络后重试');
            }
            // 整包版本过低时，requirePackageUpdate 已设置平台对应的提示。
            if (!view) return false;
            await view.waitRetry();
        }
    }

    private getConfig(): HotUpdateConfig {
        return (oops.config.game.data?.hotUpdate ?? {}) as HotUpdateConfig;
    }

    private async openView(): Promise<IHotUpdateView | null> {
        try {
            return await Pages.open(UIID.HotUpdate);
        } catch (err) {
            console.warn('[HotUpdate] 启动页打开失败', err);
            this.closeView();
            return null;
        }
    }

    private closeView(): void {
        try {
            Pages.close(UIID.HotUpdate);
        } catch (err) {
            console.warn('[HotUpdate] 启动页关闭失败', err);
        }
    }

    private async attempt(
        view: IHotUpdateView | null,
        cfg: HotUpdateConfig,
        bundleName: string,
        openLogin: OpenLogin | undefined
    ): Promise<HotUpdateOutcome> {
        view?.setText('正在检查更新…');

        const remote = await fetchRemoteVersion(this.net, cfg);
        if (!remote && this.packageMessage) {
            return this.requirePackageUpdate(view, this.packageMessage);
        }

        // 远端显式关闭更新时仍按既定策略使用默认包。
        const manifest = remote?.enabled === false ? null : remote;
        const clientVersion = oops.config.game.version;
        if (manifest?.minClientVersion && compareVersion(clientVersion, manifest.minClientVersion) < 0) {
            return this.requirePackageUpdate(
                view,
                manifest.message || `当前版本过低（${clientVersion}），请更新游戏`
            );
        }

        const game = manifest?.game;
        if (game?.minClientVersion && compareVersion(clientVersion, game.minClientVersion) < 0) {
            return this.requirePackageUpdate(view, '游戏资源已更新，请更新客户端后再进入');
        }
        this.packageMessage = '';

        const cached = HotUpdateStore.getGameVersion();
        const bundled = this.getBundledVersion(bundleName);
        if (game) {
            const { version, size } = game;
            if (view && version !== this.confirmedVersion && version !== cached && version !== bundled) {
                await view.confirmUpdate({ version, size });
                this.confirmedVersion = version;
            }
            view?.setText('正在准备更新资源…', '更新期间请保持网络连接');
        }

        const outcome = await this.launch(view, bundleName, openLogin, game);
        if (outcome === 'ok') {
            if (openLogin && game && game.version !== cached) HotUpdateStore.setGameVersion(game.version);
            return 'ok';
        }
        // 加载或绑定失败都允许恢复上次可用版本。回退不再递归，也不改写记录。
        if (cached && cached !== (game?.version ?? bundled)) {
            view?.setText('正在恢复上次的资源…');
            return this.launch(view, bundleName, openLogin, { version: cached, baseUrl: game?.baseUrl });
        }
        // 历史版本可能仍指向未包含新配表的旧包，此时尝试随客户端发布的版本。
        if (outcome === 'tables' && game && game.version !== bundled) {
            return this.launch(view, bundleName, openLogin);
        }
        return outcome;
    }

    /** 主包 settings.assets.bundleVers 里记录的版本，即随包发布的资源版本。 */
    private getBundledVersion(bundleName: string): string {
        const versions = assetManager.downloader?.bundleVers;
        const version = versions?.[bundleName];
        return typeof version === 'string' ? version : '';
    }

    /** 需要整包更新：小游戏若已下载好新包直接重启，否则提示等待。 */
    private requirePackageUpdate(view: IHotUpdateView | null, message: string): HotUpdateOutcome {
        this.packageMessage = message;
        if (platform.update.applyIfReady()) {
            // applyUpdate 会立即重启，这里的返回值已经不重要
            return 'package';
        }
        view?.setRetry(
            platform.update.supported
                ? `${message}，新版本下载完成后会提示重启`
                : message,
            'package'
        );
        return 'package';
    }

    /** 只有登录页完成资源加载和脚本绑定后，才认为本次启动成功。 */
    private async launch(
        view: IHotUpdateView | null,
        bundleName: string,
        openLogin: OpenLogin | undefined,
        game?: GameVersionInfo
    ): Promise<HotUpdateOutcome> {
        const previousBundle = oops.res.defaultBundleName;
        let phase: HotUpdateOutcome = 'resource';
        try {
            clearGameTables();
            if (game) {
                const { version, baseUrl } = game;
                if (baseUrl) await RemoteBundleUpdater.verifyConfig(this.net, baseUrl, version);
                await RemoteBundleUpdater.loadAndPreload(bundleName, version, (ratio, text) => {
                    view?.setProgress(ratio, text);
                });
            } else {
                view?.setText('正在加载游戏资源…');
                await RemoteBundleUpdater.loadLocal(bundleName);
                view?.setText('正在加载游戏配置…');
            }

            phase = 'tables';
            oops.res.defaultBundleName = bundleName;
            await loadGameTables();
            if (game) view?.setProgress(1, '正在进入游戏…');
            else view?.setText('正在进入游戏…');

            phase = 'login';
            await openLogin?.();
            return 'ok';
        } catch (error) {
            clearGameTables();
            oops.res.defaultBundleName = previousBundle;
            if (phase === 'login') console.error('[HotUpdate] 打开登录页失败', error);
            else console.warn('[HotUpdate] 资源包加载失败', game?.version ?? '(local)', error);
            return phase;
        }
    }
}
