import { AudioClip, Prefab, sys } from 'cc';
import { oops } from 'db://oops-framework/core/Oops';
import type { AssetType } from 'db://oops-framework/core/common/loader/ResLoader';
import { requiredGamePrefabs } from '../game/ui/UIAssets';
import type { NetworkManager } from '../network/NetworkManager';
import type { GameVersionInfo, IHotUpdateView } from './HotUpdateTypes';

/** 默认包、指定版本和回退版本共用同一套加载与验收逻辑。 */
export async function loadGameBundle(
    net: Pick<NetworkManager, 'loadRemoteJson'>,
    name: string,
    game: GameVersionInfo | undefined,
    view: IHotUpdateView | null,
): Promise<void> {
    if (!game) view?.setText('正在加载游戏资源…');
    // Cocos 在目标配置缺失时可能静默加载随包版本。先核对 CDN 上对应的配置。
    if (game?.baseUrl && !sys.isNative) {
        const base = game.baseUrl.replace(/\/+$/, '');
        const config = await net.loadRemoteJson(`${base}/config.${game.version}.json`);
        if (!config || typeof config !== 'object' || Array.isArray(config)) {
            throw new Error(`资源版本配置无效: ${game.version}`);
        }
    }

    // Oops 按包名复用已加载的包。换版本前先释放，加载失败时会返回 null。
    oops.res.removeBundle(name);
    oops.log.logConfig(game?.version ?? '(local)', '[HotUpdate] 加载资源包版本');
    const bundle = await oops.res.loadBundle(name, game ? { version: game.version } : null);
    if (!bundle) throw new Error(`加载资源包失败: ${name}@${game?.version ?? 'local'}`);
    for (const path of requiredGamePrefabs()) {
        if (!bundle.getInfoWithPath(path, Prefab)) throw new Error(`资源包缺少页面: ${name}/${path}`);
    }

    if (!game) {
        view?.setText('正在加载游戏配置…');
        return;
    }

    // Oops loadDir 只有回调接口。等待完成后再切换默认包，避免回退与旧请求交错。
    function loadDir(dir: string, type: AssetType, start: number, weight: number): Promise<void> {
        return new Promise((resolve, reject) => {
            oops.res.loadDir(name, dir, type, (finished, total) => {
                const ratio = total > 0 ? Math.min(1, finished / total) : 0;
                view?.setProgress(start + ratio * weight);
            }, (error: Error | null) => error ? reject(error) : resolve());
        });
    }

    view?.setProgress(0.05, '正在加载界面资源…');
    await loadDir('ui', Prefab, 0.05, 0.7);
    view?.setProgress(0.75, '正在加载游戏音效…');
    try {
        await loadDir('audio', AudioClip, 0.75, 0.24);
    } catch (error) {
        console.warn('[HotUpdate] 音效预加载失败，继续启动', error);
    }
    view?.setProgress(0.99, '正在加载游戏配置…');
}
