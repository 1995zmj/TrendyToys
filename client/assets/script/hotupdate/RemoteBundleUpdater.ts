import { AssetManager, assetManager, AudioClip, Prefab, sys } from 'cc';
import { oops } from '../../../extensions/oops-plugin-framework/assets/core/Oops';
import { platform } from '../platform/Platform';
import { CommonDialogAsset, UIConfigData, UIID, WishStageAsset } from '../game/ui/UIConfig';

export type HotUpdateProgress = (ratio: number, text?: string) => void;

/** 远程资源包加载、卸载与预加载。三端共用。 */
export class RemoteBundleUpdater {
    /** 加载包内自带的本地资源包。 */
    static loadLocal(bundleName: string): Promise<AssetManager.Bundle> {
        return this.load(bundleName, null);
    }

    /** 按版本加载资源包；version 为空时使用构建时写入的版本。 */
    static async load(bundleName: string, version: string | null): Promise<AssetManager.Bundle> {
        // 已加载的旧包会直接命中内存缓存，必须连同资源一起卸载
        const old = assetManager.getBundle(bundleName);
        if (old) {
            old.releaseAll();
            assetManager.removeBundle(old);
        }
        console.log('[HotUpdate] loadBundle', bundleName, version ?? '(local)');
        const bundle = await oops.res.loadBundle(bundleName, version ? { version } : null);
        // oops 的 loadBundle 失败时会 resolve(null) 而不是 reject，
        // 这里必须转成异常，否则后面的 loadDir 会拿到空 bundle，回退逻辑也不会触发。
        if (!bundle) {
            throw new Error(`加载资源包失败: ${bundleName}@${version ?? 'local'}`);
        }
        // 只查路径，不加载大图。避免回滚到仍需逐套立绘预制体的旧资源包。
        for (const path of [UIConfigData[UIID.Login].prefab, UIConfigData[UIID.Home].prefab,
            CommonDialogAsset.prefab, WishStageAsset.prefab, WishStageAsset.preview]) {
            if (!bundle.getInfoWithPath(path, Prefab)) {
                throw new Error(`资源包缺少页面: ${bundleName}/${path}`);
            }
        }
        return bundle;
    }

    /**
     * 加载前确认目标版本的 config 真的存在。
     *
     * 引擎在 config 下载失败时可能回退到主包 bundleVers 里的旧版本并返回成功，
     * 表现为“页面说更新了，实际还是旧包”。这里先显式校验一次。
     * 原生平台的远程包语义不同，交给 AssetsManager 链路处理。
     */
    static async verifyConfig(
        baseUrl: string,
        version: string,
        timeoutMs = 5000
    ): Promise<void> {
        if (sys.isNative) {
            return;
        }
        const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
        const url = `${base}config.${version}.json`;
        try {
            const res = await platform.http.request(url, {
                method: 'GET',
                timeoutMs,
            });
            if (res.statusCode < 200 || res.statusCode >= 300 || !res.data) {
                throw new Error(`HTTP ${res.statusCode}`);
            }
        } catch (err) {
            throw new Error(`资源版本校验失败 ${version}: ${err}`);
        }
    }

    /** 加载资源包并预加载窗口 prefab、音效，进度会驱动启动页。 */
    static async loadAndPreload(
        bundleName: string,
        version: string,
        onProgress: HotUpdateProgress
    ): Promise<AssetManager.Bundle> {
        const bundle = await this.load(bundleName, version);

        onProgress(0.05, '正在加载界面资源…');
        await this.loadDir(bundleName, 'ui', Prefab, (ratio) => {
            onProgress(0.05 + ratio * 0.7);
        });
        onProgress(0.75, '正在加载游戏音效…');
        await this.loadDir(bundleName, 'audio', AudioClip, (ratio) => {
            onProgress(0.75 + ratio * 0.24);
        });

        onProgress(1, '正在进入游戏…');
        return bundle;
    }

    private static loadDir(
        bundleName: string,
        dir: string,
        type: new (...args: any[]) => any,
        onProgress: (ratio: number) => void
    ): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            oops.res.loadDir(
                bundleName,
                dir,
                type as any,
                (finished: number, total: number) => {
                    onProgress(total > 0 ? Math.min(1, finished / total) : 0);
                },
                (err: Error | null) => {
                    if (err) {
                        reject(err);
                    } else {
                        resolve();
                    }
                }
            );
        });
    }
}
