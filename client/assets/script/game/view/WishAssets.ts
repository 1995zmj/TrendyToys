import { Asset, assetManager } from 'cc';
import type { WishCharacter } from '../WishState';
import { WishStageAsset } from '../ui/UIAssets';

export interface WishCatalog {
    characters: WishCharacter[];
    uuids: Record<string, string>;
}

/** 图鉴资源路径相对 Char。每次成功取得一个引用，调用方在换图或退出时释放。 */
export class WishAssets {
    constructor(private readonly uuids: Record<string, string>) {}

    acquire<T extends Asset>(file: string, type: new () => T): Promise<T> {
        return new Promise((resolve, reject) => {
            const uuid = this.uuids[file];
            if (!uuid) return reject(new Error('图鉴未登记资源 ' + file));
            assetManager.loadAny({ uuid, bundle: WishStageAsset.bundle }, (error, asset: Asset) => {
                if (error) return reject(error);
                if (!(asset instanceof type)) return reject(new Error('图鉴资源类型不符 ' + file));
                asset.addRef();
                resolve(asset);
            });
        });
    }
}
