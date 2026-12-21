import { assetManager } from 'cc';
import { PREVIEW } from 'cc/env';
import { oops } from 'db://oops-framework/core/Oops';
import { clearGameTables, loadGameTables } from '../game/GameTables';
import { Pages } from '../game/ui/Pages';
import { UIID } from '../game/ui/UIAssets';
import type { NetworkManager } from '../network/NetworkManager';
import { platform } from '../platform/Platform';
import type { GameVersionInfo, HotUpdateConfig, IHotUpdateView } from './HotUpdateTypes';
import { loadGameBundle } from './RemoteBundleUpdater';
import { fetchRemoteVersion, packageUpdateMessage, readGameVersion, saveGameVersion } from './RemoteVersion';

type OpenLogin = () => Promise<void>;
type LaunchResult = 'ok' | 'resource' | 'tables' | 'login';

/** 启动页贯穿版本检查、一次回退和手动重试，直到登录页完成绑定。 */
export class HotUpdateManager {
    constructor(private readonly net: Pick<NetworkManager, 'loadRemoteJson'>) {}

    async run(openLogin?: OpenLogin): Promise<boolean> {
        // 小游戏整包更新独立于资源热更。
        platform.update.listen();
        const config: HotUpdateConfig = oops.config.game.data?.hotUpdate ?? {};
        const name = config.bundle || 'game';
        const checkRemote = !PREVIEW && config.enabled && !!config.versionUrl?.trim();
        const bundled = checkRemote ? assetManager.downloader?.bundleVers?.[name] ?? '' : '';
        const view = await Pages.open(UIID.HotUpdate).catch(error => {
            console.warn('[HotUpdate] 启动页打开失败', error);
            this.closeView();
            return null;
        });
        const launch = (game?: GameVersionInfo) => this.launch(view, name, openLogin, game);
        let confirmedVersion = '';
        let packageMessage = '';

        while (true) {
            view?.reset();
            const manifest = checkRemote ? await fetchRemoteVersion(this.net, config) : null;
            // 只有有效清单才能解除上次的整包更新要求，超时或无效响应不能放行。
            if (manifest) packageMessage = packageUpdateMessage(manifest, oops.config.game.version);
            if (packageMessage) {
                if (!platform.update.applyIfReady()) {
                    const hint = platform.update.supported ? '，新版本下载完成后会提示重启' : '';
                    view?.setRetry(packageMessage + hint, 'package');
                }
            } else {
                const game = manifest?.enabled === false ? undefined : manifest?.game;
                const cached = checkRemote ? readGameVersion() : '';
                if (view && game && ![confirmedVersion, cached, bundled].includes(game.version)) {
                    await view.confirmUpdate(game);
                    confirmedVersion = game.version;
                }

                if (game) view?.setText('正在准备更新资源…', '更新期间请保持网络连接');
                let result = await launch(game);
                if (result === 'ok') {
                    if (openLogin && game && game.version !== cached) saveGameVersion(game.version);
                } else if (cached && cached !== (game?.version ?? bundled)) {
                    view?.setText('正在恢复上次的资源…');
                    result = await launch({ version: cached, baseUrl: game?.baseUrl });
                } else if (result === 'tables' && game && game.version !== bundled) {
                    // 旧远端包缺表且没有可用的历史版本时，尝试随包版本。
                    result = await launch();
                }

                if (result === 'ok') {
                    if (view) this.closeView();
                    return true;
                }
                if (result === 'login') view?.setRetry('登录页加载失败，请重新加载', 'login');
                else view?.setRetry(checkRemote ? '资源更新失败，请检查网络后重试' : '游戏资源加载失败，请重试');
            }
            if (!view) return false;
            await view.waitRetry();
        }
    }

    private async launch(
        view: IHotUpdateView | null,
        name: string,
        openLogin?: OpenLogin,
        game?: GameVersionInfo,
    ): Promise<LaunchResult> {
        const previous = oops.res.defaultBundleName;
        let phase: LaunchResult = 'resource';
        try {
            clearGameTables();
            await loadGameBundle(this.net, name, game, view);
            phase = 'tables';
            oops.res.defaultBundleName = name;
            await loadGameTables();
            if (game) view?.setProgress(1, '正在进入游戏…');
            else view?.setText('正在进入游戏…');

            phase = 'login';
            await openLogin?.();
            return 'ok';
        } catch (error) {
            clearGameTables();
            oops.res.defaultBundleName = previous;
            if (phase === 'login') console.error('[HotUpdate] 打开登录页失败', error);
            else console.warn('[HotUpdate] 资源包加载失败', game?.version ?? '(local)', error);
            return phase;
        }
    }

    private closeView(): void {
        try {
            Pages.close(UIID.HotUpdate);
        } catch (error) {
            console.warn('[HotUpdate] 启动页关闭失败', error);
        }
    }
}
