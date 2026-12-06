import { platform } from '../platform/Platform';
import {
    HOT_UPDATE_PROTOCOL,
    HotUpdateConfig,
    isValidBundleVersion,
    VersionManifest,
} from './HotUpdateTypes';

/** 给 URL 加时间戳，避免 CDN / 浏览器缓存住旧版本文件。 */
function withCacheBust(url: string): string {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}t=${Date.now()}`;
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 拉取远程 version.json。
 * 失败返回 null；由调用方决定回退到本地包还是重试。
 */
export async function fetchRemoteVersion(cfg: HotUpdateConfig): Promise<VersionManifest | null> {
    const url = cfg.versionUrl?.trim();
    if (!url) {
        return null;
    }

    const retries = Math.max(0, cfg.retry ?? 1);
    const timeout = Math.max(1000, cfg.timeout ?? 5000);

    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const response = await platform.http.request<VersionManifest>(withCacheBust(url), {
                method: 'GET',
                timeoutMs: timeout,
            });
            if (response.statusCode < 200 || response.statusCode >= 300) {
                throw new Error(`HTTP ${response.statusCode}`);
            }
            const data = response.data;
            if (!data || typeof data !== 'object') {
                throw new Error('version.json 内容不是对象');
            }
            if (data.protocol != null && data.protocol > HOT_UPDATE_PROTOCOL) {
                console.warn('[HotUpdate] version.json 协议版本过高，忽略', data.protocol);
                return null;
            }
            if (data.game && !isValidBundleVersion(data.game.version)) {
                console.warn('[HotUpdate] version.json 中的资源版本非法', data.game.version);
                return null;
            }
            return data;
        } catch (err) {
            if (attempt < retries) {
                await delay(400 * (attempt + 1));
            } else {
                console.warn('[HotUpdate] version.json 获取失败', err);
            }
        }
    }
    return null;
}
