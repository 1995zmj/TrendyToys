import { oops } from 'db://oops-framework/core/Oops';
import { TimeUtil } from 'db://oops-framework/core/utils/TimeUtils';
import { STORAGE_PREFIX } from '../GameEnvironment';
import type { NetworkManager } from '../network/NetworkManager';
import {
    compareVersion,
    HOT_UPDATE_PROTOCOL,
    HotUpdateConfig,
    isValidBundleVersion,
    VersionManifest,
} from './HotUpdateTypes';

// 兼容旧缓存的原始字符串格式。存储异常不能阻断启动或触发回退。
const GAME_VERSION_KEY = STORAGE_PREFIX + 'hotupdate.game.version';

export function readGameVersion(): string {
    try {
        const version = oops.storage.get(GAME_VERSION_KEY, '');
        return isValidBundleVersion(version) ? version : '';
    } catch (error) {
        console.warn('[HotUpdate] 读取资源版本失败', error);
        return '';
    }
}

export function saveGameVersion(version: string): void {
    try {
        oops.storage.set(GAME_VERSION_KEY, version);
    } catch (error) {
        console.warn('[HotUpdate] 保存资源版本失败', error);
    }
}

/** 整包门槛优先于单个资源包的门槛。 */
export function packageUpdateMessage(manifest: VersionManifest, client: string): string {
    if (manifest.enabled === false) return '';
    if (manifest.minClientVersion && compareVersion(client, manifest.minClientVersion) < 0) {
        return manifest.message || `当前版本过低（${client}），请更新游戏`;
    }
    const minimum = manifest.game?.minClientVersion;
    return minimum && compareVersion(client, minimum) < 0 ? '游戏资源已更新，请更新客户端后再进入' : '';
}

/**
 * 拉取远程 version.json。
 * 失败返回 null；由调用方决定回退到本地包还是重试。
 */
export async function fetchRemoteVersion(
    net: Pick<NetworkManager, 'loadRemoteJson'>,
    cfg: HotUpdateConfig
): Promise<VersionManifest | null> {
    const url = cfg.versionUrl?.trim();
    if (!url) return null;

    const prefix = url + (url.includes('?') ? '&' : '?') + 't=';
    const retries = Math.max(0, cfg.retry ?? 1);
    const timeout = Math.max(1000, cfg.timeout ?? 5000);

    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const data = await net.loadRemoteJson<VersionManifest>(prefix + Date.now(), timeout);
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                throw new Error('version.json 内容不是对象');
            }
            if (data.protocol != null && data.protocol > HOT_UPDATE_PROTOCOL) {
                console.warn('[HotUpdate] version.json 协议版本过高，忽略', data.protocol);
                return null;
            }
            if (data.game && (!isValidBundleVersion(data.game.version)
                || (data.game.baseUrl != null && typeof data.game.baseUrl !== 'string'))) {
                console.warn('[HotUpdate] version.json 中的资源版本或地址非法');
                return null;
            }
            // 同源 Web 发布的清单随站点迁移。按清单地址解析，供 Oops 预检版本配置。
            if (data.game?.baseUrl === '/trendytoys/remote/game/') {
                data.game.baseUrl = new URL(data.game.baseUrl, url).href;
            }
            return data;
        } catch (err) {
            if (attempt < retries) {
                await TimeUtil.sleep(400 * (attempt + 1));
            } else {
                console.warn('[HotUpdate] version.json 获取失败', err);
            }
        }
    }
    return null;
}
