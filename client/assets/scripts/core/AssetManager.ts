import { Asset, AssetManager as CCAssetManager, assetManager, resources, SpriteFrame } from 'cc';

type AssetConstructor<T extends Asset> = new (...args: any[]) => T;

/**
 * 资源加载入口。
 * 现在只包了 resources / AssetBundle 两条路径，后续可以在这里加引用计数和预加载队列。
 */
export class AssetManager {
    private readonly _bundles = new Map<string, CCAssetManager.Bundle>();

    async loadBundle(name: string): Promise<CCAssetManager.Bundle> {
        const cached = this._bundles.get(name);
        if (cached) {
            return cached;
        }
        const bundle = await new Promise<CCAssetManager.Bundle>((resolve, reject) => {
            assetManager.loadBundle(name, (err, result) => {
                if (err) {
                    reject(err);
                    return;
                }
                resolve(result);
            });
        });
        this._bundles.set(name, bundle);
        return bundle;
    }

    async load<T extends Asset>(
        path: string,
        type: AssetConstructor<T>,
        bundleName?: string
    ): Promise<T> {
        if (!bundleName || bundleName === 'resources') {
            return new Promise<T>((resolve, reject) => {
                resources.load(path, type, (err, asset) => {
                    if (err) {
                        reject(err);
                        return;
                    }
                    resolve(asset);
                });
            });
        }

        const bundle = await this.loadBundle(bundleName);
        return new Promise<T>((resolve, reject) => {
            bundle.load(path, type, (err, asset) => {
                if (err) {
                    reject(err);
                    return;
                }
                resolve(asset);
            });
        });
    }

    loadSpriteFrame(path: string, bundleName?: string): Promise<SpriteFrame> {
        return this.load(path, SpriteFrame, bundleName);
    }

    release(path: string, bundleName?: string): void {
        if (!bundleName || bundleName === 'resources') {
            resources.release(path);
            return;
        }
        this._bundles.get(bundleName)?.release(path);
    }
}

export const assets = new AssetManager();
