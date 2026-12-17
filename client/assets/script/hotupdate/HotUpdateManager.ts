import { assetManager, Prefab } from 'cc';
import { PREVIEW } from 'cc/env';
import { oops } from '../../../extensions/oops-plugin-framework/assets/core/Oops';
import { platform } from '../platform/Platform';
import { UIConfigData, UIID } from '../game/ui/UIConfig';
import { HotUpdateStore } from './HotUpdateStore';
import {
    compareVersion,
    HotUpdateConfig,
    HotUpdateOutcome,
    IHotUpdateView,
    isValidBundleVersion,
} from './HotUpdateTypes';
import { fetchRemoteVersion } from './RemoteVersion';
import { RemoteBundleUpdater } from './RemoteBundleUpdater';
import { HotUpdateView } from './view/HotUpdateView';
import { IslandUpdateView } from './view/IslandUpdateView';

/**
 * 热更新编排。
 *
 * 流程：拉 version.json → 客户端兼容性检查 → 发现新版本先弹窗确认
 *      → 玩家点击后按版本加载远程 game 包 → 预加载资源 → 切换默认包。
 *
 * 失败时停在启动页，玩家点“重新加载”后重试；资源包加载失败会先回退到
 * 上一次成功的版本（HotUpdateStore）。
 */
export class HotUpdateManager {
    /** 玩家已经确认过的目标版本；失败重试时不再重复弹窗。 */
    private confirmedVersion = '';

    /** 资源就绪后启动登录页，交接完成前保留首包画面。 */
    async run(openLogin?: () => Promise<void>): Promise<boolean> {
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
                ? await this.loadLocal(view, bundleName)
                : await this.attempt(view, cfg, bundleName);
            if (outcome === 'ok') {
                try {
                    await openLogin?.();
                    if (view) this.closeView();
                    return true;
                } catch (error) {
                    console.error('[HotUpdate] 打开登录页失败', error);
                    view?.setRetry('登录页加载失败，请重新加载', 'login');
                }
            } else if (outcome === 'retry') {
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
            // 首包缺图时 Oops 的 open 可能一直等待，先确认预制体可加载。
            const cfg = UIConfigData[UIID.HotUpdate];
            if (!await oops.res.load(cfg.bundle!, cfg.prefab, Prefab)) return null;
            const node = await oops.gui.open(UIID.HotUpdate);
            if (!node) return null;
            const existing = node.getComponent(HotUpdateView);
            if (existing) return existing;
            const page = node.getComponent(IslandUpdateView) ?? node.addComponent(IslandUpdateView);
            page.init();
            return page;
        } catch (err) {
            console.warn('[HotUpdate] 启动页打开失败', err);
            this.closeView();
            return null;
        }
    }

    private closeView(): void {
        try {
            oops.gui.remove(UIID.HotUpdate);
        } catch (err) {
            console.warn('[HotUpdate] 启动页关闭失败', err);
        }
    }

    private async attempt(
        view: IHotUpdateView | null,
        cfg: HotUpdateConfig,
        bundleName: string
    ): Promise<HotUpdateOutcome> {
        view?.setText('正在检查更新…');

        const remote = await fetchRemoteVersion(cfg);
        if (!remote || remote.enabled === false) {
            return this.useLocalOrCached(view, bundleName);
        }

        const clientVersion = oops.config.game.version;
        if (remote.minClientVersion && compareVersion(clientVersion, remote.minClientVersion) < 0) {
            return this.requirePackageUpdate(
                view,
                remote.message || `当前版本过低（${clientVersion}），请更新游戏`
            );
        }

        const game = remote.game;
        if (!game || !isValidBundleVersion(game.version)) {
            return this.useLocalOrCached(view, bundleName);
        }
        if (game.minClientVersion && compareVersion(clientVersion, game.minClientVersion) < 0) {
            return this.requirePackageUpdate(view, '游戏资源已更新，请更新客户端后再进入');
        }

        // 检测到新版本不要直接下载：先弹窗，玩家确认后再更新
        await this.confirmIfNeeded(view, bundleName, game.version, game.size);
        view?.setText('正在准备更新资源…', '更新期间请保持网络连接');
        return this.loadTarget(view, bundleName, game.version, game.baseUrl);
    }

    /**
     * 目标版本与当前可用版本不同时，弹窗等待玩家确认。
     *
     * “当前可用版本”优先取上一次成功加载的版本，其次取主包内置的 bundle 版本；
     * 两者都不匹配才视为新发布的热更。弹窗失败（启动页没打开）时直接继续，
     * 避免玩家卡死在检查阶段。
     */
    private async confirmIfNeeded(
        view: IHotUpdateView | null,
        bundleName: string,
        target: string,
        size?: number
    ): Promise<void> {
        if (!view || !this.isNewVersion(bundleName, target)) {
            return;
        }
        console.log('[HotUpdate] 发现新版本，等待玩家确认', target);
        await view.confirmUpdate({ version: target, size });
        this.confirmedVersion = target;
    }

    private isNewVersion(bundleName: string, target: string): boolean {
        // 同一次启动里已经点过“立即更新”，重试时不再打扰玩家
        if (this.confirmedVersion === target) {
            return false;
        }
        if (HotUpdateStore.getGameVersion() === target) {
            return false;
        }
        return this.getBundledVersion(bundleName) !== target;
    }

    /** 主包 settings.assets.bundleVers 里记录的版本，即随包发布的资源版本。 */
    private getBundledVersion(bundleName: string): string {
        const versions = assetManager.downloader?.bundleVers;
        const version = versions?.[bundleName];
        return typeof version === 'string' ? version : '';
    }

    /** 需要整包更新：小游戏若已下载好新包直接重启，否则提示等待。 */
    private requirePackageUpdate(view: IHotUpdateView | null, message: string): HotUpdateOutcome {
        if (platform.update.applyIfReady()) {
            // applyUpdate 会立即重启，这里的返回值已经不重要
            return 'fatal';
        }
        view?.setRetry(
            platform.update.supported
                ? `${message}，新版本下载完成后会提示重启`
                : message,
            'package'
        );
        return 'fatal';
    }

    /** 远程不可用时优先用包内资源，其次用上一次成功下载的版本。 */
    private async useLocalOrCached(
        view: IHotUpdateView | null,
        bundleName: string
    ): Promise<HotUpdateOutcome> {
        if (await this.loadLocal(view, bundleName) === 'ok') return 'ok';

        const cached = HotUpdateStore.getGameVersion();
        if (!cached) {
            return 'retry';
        }
        view?.setText('正在恢复上次的资源…');
        return this.loadTarget(view, bundleName, cached);
    }

    private async loadTarget(
        view: IHotUpdateView | null,
        bundleName: string,
        version: string,
        baseUrl?: string
    ): Promise<HotUpdateOutcome> {
        try {
            if (baseUrl) {
                await RemoteBundleUpdater.verifyConfig(baseUrl, version);
            }
            await RemoteBundleUpdater.loadAndPreload(bundleName, version, (ratio, text) => {
                view?.setProgress(ratio, text);
            });
            HotUpdateStore.setGameVersion(version);
            oops.res.defaultBundleName = bundleName;
            console.log('[HotUpdate] 资源包已就绪', version);
            return 'ok';
        } catch (err) {
            console.warn('[HotUpdate] 资源包加载失败', version, err);

            // 新版本下载失败时回退到上一次成功的版本
            const cached = HotUpdateStore.getGameVersion();
            if (cached && cached !== version) {
                try {
                    view?.setText('正在恢复上次的资源…');
                    if (baseUrl) {
                        await RemoteBundleUpdater.verifyConfig(baseUrl, cached);
                    }
                    await RemoteBundleUpdater.loadAndPreload(bundleName, cached, (ratio, text) => {
                        view?.setProgress(ratio, text);
                    });
                    oops.res.defaultBundleName = bundleName;
                    console.log('[HotUpdate] 已回退到上次版本', cached);
                    return 'ok';
                } catch (fallbackErr) {
                    console.warn('[HotUpdate] 回退失败', fallbackErr);
                }
            }
            return 'retry';
        }
    }

    private async loadLocal(view: IHotUpdateView | null, bundleName: string): Promise<HotUpdateOutcome> {
        view?.setText('正在加载游戏资源…');
        try {
            await RemoteBundleUpdater.loadLocal(bundleName);
            oops.res.defaultBundleName = bundleName;
            // 默认包只加载了配置，登录贴图仍待加载，保持无百分比的等待状态。
            view?.setText('正在进入游戏…');
            return 'ok';
        } catch (err) {
            console.warn('[HotUpdate] 本地资源包加载失败', err);
            return 'retry';
        }
    }
}
