import { DouyinPlatform } from './DouyinPlatform';
import { IPlatform, MiniGameHost } from './PlatformTypes';
import { WebPlatform } from './WebPlatform';
import { WechatPlatform } from './WechatPlatform';

/** 平台工厂：探测不到时返回 null，由 Registry 继续尝试下一个。 */
export type PlatformCreator = () => IPlatform | null;

/**
 * 平台注册表。
 *
 * 按注册顺序探测，命中即返回；新增平台只需注册一个 PlatformCreator，
 * 游戏层与已有平台实现都不需要改动（开闭原则）。
 */
export class PlatformRegistry {
    private readonly _creators: PlatformCreator[] = [];

    register(creator: PlatformCreator): this {
        this._creators.push(creator);
        return this;
    }

    resolve(fallback: PlatformCreator): IPlatform {
        for (const creator of this._creators) {
            const platform = creator();
            if (platform) {
                return platform;
            }
        }
        const platform = fallback();
        if (!platform) {
            throw new Error('没有可用的平台实现');
        }
        return platform;
    }
}

function getMiniGameHost(name: 'wx' | 'tt'): MiniGameHost | null {
    const host = (globalThis as any)[name];
    return host && typeof host === 'object' ? (host as MiniGameHost) : null;
}

/** 探测顺序：抖音 → 微信 → Web。 */
export function createPlatform(): IPlatform {
    return new PlatformRegistry()
        .register(() => {
            const host = getMiniGameHost('tt');
            return host ? new DouyinPlatform(host) : null;
        })
        .register(() => {
            const host = getMiniGameHost('wx');
            return host ? new WechatPlatform(host) : null;
        })
        .resolve(() => new WebPlatform());
}
